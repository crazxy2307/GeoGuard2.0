const { body } = require('express-validator');
const { validate } = require('../middleware/validate');
const Comment = require('../models/comment');
const Incident = require('../models/incident');
const User = require('../models/user');
const { cacheGet, cacheSet, cacheDelPattern } = require('../config/redis');
const { validateIncidentText, assessCommentRelevance } = require('../services/aiVerification.service');
const { connectedUsers } = require('../sockets');

const AUTO_HIDE_FLAG_THRESHOLD = 2;

const toId = (v) => (v ? v.toString() : null);

const createCommentValidation = [
  body('text').trim().isLength({ min: 3, max: 500 }),
  body('parentCommentId').optional({ nullable: true }).isMongoId(),
  validate,
];

const updateCommentValidation = [
  body('text').trim().isLength({ min: 3, max: 500 }),
  validate,
];

const moderateCommentValidation = [
  body('action').isIn(['restore', 'hide']),
  validate,
];

const parseMentions = async (text) => {
  const mentionNames = Array.from(new Set(((text || '').match(/@([a-zA-Z0-9_\-.]+)/g) || [])
    .map((t) => t.replace('@', '').trim().toLowerCase())
    .filter(Boolean)));

  if (!mentionNames.length) return [];

  const users = await User.find({
    $expr: {
      $in: [{ $toLower: '$name' }, mentionNames],
    },
  }).select('_id').limit(10).lean();

  return users.map((u) => u._id);
};

const buildIncidentContext = (incident) => ({
  title: incident?.title,
  description: incident?.description,
  category: incident?.category,
  city: incident?.city,
  country: incident?.country,
  tags: incident?.tags || [],
  aiTags: incident?.aiTags || [],
});

const buildCommentTree = (roots, allReplies, currentUserId) => {
  const repliesByParent = new Map();
  allReplies.forEach((reply) => {
    const key = toId(reply.parentCommentId);
    if (!key) return;
    if (!repliesByParent.has(key)) repliesByParent.set(key, []);
    repliesByParent.get(key).push({
      ...reply,
      isFlaggedByMe: !!currentUserId && reply.flags?.some((id) => toId(id) === toId(currentUserId)),
    });
  });

  return roots.map((root) => ({
    ...root,
    isFlaggedByMe: !!currentUserId && root.flags?.some((id) => toId(id) === toId(currentUserId)),
    replies: repliesByParent.get(toId(root._id)) || [],
  }));
};

const createComment = async (req, res) => {
  try {
    const { incidentId } = req.params;
    const { text, parentCommentId = null } = req.body;

    const incident = await Incident.findById(incidentId).select('_id isActive title description category city country tags aiTags userId').lean();
    if (!incident || !incident.isActive) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    if (parentCommentId) {
      const parent = await Comment.findOne({ _id: parentCommentId, incidentId, deletedAt: null }).select('_id text').lean();
      if (!parent) return res.status(404).json({ error: 'Parent comment not found' });
    }

    const textValidation = await validateIncidentText('other', 'comment', text || '');
    if (textValidation && textValidation.is_spam) {
      return res.status(400).json({ error: textValidation.reason || 'Your comment appears to be spam.' });
    }

    const relevance = await assessCommentRelevance({
      incident: buildIncidentContext(incident),
      text,
      parentText: parentCommentId
        ? (await Comment.findById(parentCommentId).select('text').lean())?.text || ''
        : '',
    });

    if (relevance?.verdict === 'spam') {
      return res.status(400).json({ error: relevance.reason || 'Comment looks like spam.', decision: relevance.verdict, score: relevance.score });
    }

    if (relevance?.verdict === 'off_topic') {
      return res.status(400).json({
        error: 'Comment is off-topic for this incident and was removed.',
        decision: relevance.verdict,
        score: relevance.score,
        reason: relevance.reason,
      });
    }

    const mentions = await parseMentions(text);

    const created = await Comment.create({
      incidentId,
      userId: req.user._id,
      parentCommentId: parentCommentId || null,
      text,
      mentions,
      relevanceVerdict: relevance?.verdict || 'relevant',
      relevanceScore: relevance?.score ?? null,
    });

    await Incident.findByIdAndUpdate(incidentId, {
      $inc: { commentCount: 1 },
      $set: { lastCommentAt: new Date() },
    });

    await cacheDelPattern(`comments:list:${incidentId}:*`);

    const comment = await Comment.findById(created._id)
      .populate('userId', 'name avatarUrl role')
      .lean();

    const notifyUserIds = new Set(mentions.map((id) => id.toString()));
    if (parentCommentId) {
      const parent = await Comment.findById(parentCommentId).select('userId').lean();
      if (parent?.userId) notifyUserIds.add(parent.userId.toString());
    }
    notifyUserIds.delete(req.user._id.toString());

    const payload = {
      incidentId,
      comment: {
        ...comment,
        replies: [],
        isFlaggedByMe: false,
      },
      notifyUserIds: Array.from(notifyUserIds),
    };

    req.io?.to(`incident:${incidentId}`).emit('comment:created', payload);

    const actorName = req.user.name || 'Someone';
    payload.notifyUserIds.forEach((uid) => {
      const socketId = connectedUsers.get(uid);
      if (socketId) {
        req.io?.to(socketId).emit('comment:notification', {
          incidentId,
          title: 'New Comment Activity',
          message: `${actorName} mentioned/replied to you in an incident thread.`,
        });
      }
    });

    return res.status(201).json({ comment: payload.comment });
  } catch (err) {
    console.error('Create comment error:', err);
    return res.status(500).json({ error: 'Failed to create comment' });
  }
};

const listComments = async (req, res) => {
  try {
    const { incidentId } = req.params;
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit || '20', 10)));
    const skip = (page - 1) * limit;

    const cacheKey = `comments:list:${incidentId}:${page}:${limit}`;
    if (!req.user) {
      const cached = await cacheGet(cacheKey);
      if (cached) return res.json({ ...cached, cached: true });
    }

    const [roots, totalRoots] = await Promise.all([
      Comment.find({ incidentId, parentCommentId: null, deletedAt: null })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'name avatarUrl role')
        .lean(),
      Comment.countDocuments({ incidentId, parentCommentId: null, deletedAt: null }),
    ]);

    const rootIds = roots.map((c) => c._id);
    const replies = rootIds.length
      ? await Comment.find({ incidentId, parentCommentId: { $in: rootIds }, deletedAt: null })
        .sort({ createdAt: 1 })
        .populate('userId', 'name avatarUrl role')
        .lean()
      : [];

    const currentUserId = req.user?._id;
    const comments = buildCommentTree(roots, replies, currentUserId);

    const result = {
      comments,
      total: totalRoots,
      page,
      limit,
      hasMore: page * limit < totalRoots,
    };

    if (!req.user) {
      await cacheSet(cacheKey, result, 30);
    }
    return res.json(result);
  } catch (err) {
    console.error('List comments error:', err);
    return res.status(500).json({ error: 'Failed to get comments' });
  }
};

const updateComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const { text } = req.body;

    const comment = await Comment.findById(commentId);
    if (!comment || comment.deletedAt) return res.status(404).json({ error: 'Comment not found' });

    const incident = await Incident.findById(comment.incidentId).select('title description category city country tags aiTags').lean();
    const parentComment = comment.parentCommentId
      ? await Comment.findById(comment.parentCommentId).select('text').lean()
      : null;

    const isOwner = comment.userId.toString() === req.user._id.toString();
    const isModerator = ['moderator', 'admin'].includes(req.user.role);
    if (!isOwner && !isModerator) return res.status(403).json({ error: 'Forbidden: insufficient permissions' });

    const textValidation = await validateIncidentText('other', 'comment', text || '');
    if (textValidation && textValidation.is_spam) {
      return res.status(400).json({ error: textValidation.reason || 'Your comment appears to be spam.' });
    }

    const relevance = await assessCommentRelevance({
      incident: buildIncidentContext(incident),
      text,
      parentText: parentComment?.text || '',
    });

    if (relevance?.verdict === 'spam') {
      return res.status(400).json({ error: relevance.reason || 'Comment looks like spam.', decision: relevance.verdict, score: relevance.score });
    }

    if (relevance?.verdict === 'off_topic') {
      return res.status(400).json({
        error: 'Comment is off-topic for this incident and was removed.',
        decision: relevance.verdict,
        score: relevance.score,
        reason: relevance.reason,
      });
    }

    comment.text = text;
    comment.mentions = await parseMentions(text);
    comment.relevanceVerdict = relevance?.verdict || 'relevant';
    comment.relevanceScore = relevance?.score ?? null;
    await comment.save();

    await cacheDelPattern(`comments:list:${comment.incidentId}:*`);

    const updated = await Comment.findById(comment._id).populate('userId', 'name avatarUrl role').lean();
    req.io?.to(`incident:${comment.incidentId}`).emit('comment:updated', { incidentId: comment.incidentId.toString(), comment: updated });

    return res.json({ comment: updated });
  } catch (err) {
    console.error('Update comment error:', err);
    return res.status(500).json({ error: 'Failed to update comment' });
  }
};

const deleteComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const comment = await Comment.findById(commentId);
    if (!comment || comment.deletedAt) return res.status(404).json({ error: 'Comment not found' });

    const isOwner = comment.userId.toString() === req.user._id.toString();
    const isModerator = ['moderator', 'admin'].includes(req.user.role);
    if (!isOwner && !isModerator) return res.status(403).json({ error: 'Forbidden: insufficient permissions' });

    comment.deletedAt = new Date();
    await comment.save();

    await Incident.findByIdAndUpdate(comment.incidentId, {
      $inc: { commentCount: -1 },
      $set: { lastCommentAt: new Date() },
    });

    await cacheDelPattern(`comments:list:${comment.incidentId}:*`);

    req.io?.to(`incident:${comment.incidentId}`).emit('comment:deleted', {
      incidentId: comment.incidentId.toString(),
      commentId: comment._id.toString(),
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Delete comment error:', err);
    return res.status(500).json({ error: 'Failed to delete comment' });
  }
};

const flagComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = req.user._id;

    const comment = await Comment.findById(commentId);
    if (!comment || comment.deletedAt) return res.status(404).json({ error: 'Comment not found' });

    const already = comment.flags.some((f) => toId(f) === toId(userId));
    if (already) {
      comment.flags = comment.flags.filter((f) => toId(f) !== toId(userId));
    } else {
      comment.flags.push(userId);
    }

    comment.flagCount = comment.flags.length;

    if (comment.flagCount >= AUTO_HIDE_FLAG_THRESHOLD) {
      comment.isHidden = true;
      comment.hiddenReason = 'Auto-hidden due to reports';
      if (!comment.trustPenalized) {
        await User.penalizeTrust(comment.userId, 5);
        comment.trustPenalized = true;
      }
    } else if (already && comment.hiddenReason === 'Auto-hidden due to reports') {
      comment.isHidden = false;
      comment.hiddenReason = null;
    }

    await comment.save();
    await cacheDelPattern(`comments:list:${comment.incidentId}:*`);

    const updated = await Comment.findById(comment._id).populate('userId', 'name avatarUrl role').lean();
    req.io?.to(`incident:${comment.incidentId}`).emit('comment:flagged', {
      incidentId: comment.incidentId.toString(),
      comment: updated,
    });

    return res.json({ comment: updated });
  } catch (err) {
    console.error('Flag comment error:', err);
    return res.status(500).json({ error: 'Failed to flag comment' });
  }
};

const moderateComment = async (req, res) => {
  try {
    const { commentId } = req.params;
    const { action } = req.body;

    const comment = await Comment.findById(commentId);
    if (!comment || comment.deletedAt) return res.status(404).json({ error: 'Comment not found' });

    if (action === 'restore') {
      comment.isHidden = false;
      comment.hiddenReason = null;
    } else {
      comment.isHidden = true;
      comment.hiddenReason = 'Hidden by moderator';
      if (!comment.trustPenalized) {
        await User.penalizeTrust(comment.userId, 5);
        comment.trustPenalized = true;
      }
    }

    await comment.save();
    await cacheDelPattern(`comments:list:${comment.incidentId}:*`);

    const updated = await Comment.findById(comment._id).populate('userId', 'name avatarUrl role').lean();
    req.io?.to(`incident:${comment.incidentId}`).emit('comment:updated', {
      incidentId: comment.incidentId.toString(),
      comment: updated,
    });

    return res.json({ comment: updated });
  } catch (err) {
    console.error('Moderate comment error:', err);
    return res.status(500).json({ error: 'Failed to moderate comment' });
  }
};

module.exports = {
  createCommentValidation,
  updateCommentValidation,
  moderateCommentValidation,
  createComment,
  listComments,
  updateComment,
  deleteComment,
  flagComment,
  moderateComment,
};
