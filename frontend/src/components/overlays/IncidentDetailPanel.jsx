import AppDrawer from '../ui/AppDrawer';
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ThumbsUp, ThumbsDown, MapPin, Clock, User, Shield, Eye, EyeOff, ChevronLeft, ChevronRight, Brain, RefreshCw, Trash2, MessageSquare, Send, CornerDownRight, Flag } from "lucide-react";
import { SeverityBadge, CategoryBadge } from '../ui/Badge';
import { getCategory, timeAgo } from '../../utils/helpers';
import { useVoteIncident, useConfirmIncident, useDeleteIncident } from '../../hooks/useIncidents';
import { useCreateComment, useDeleteComment, useEditComment, useFlagComment, useIncidentComments, useModerateComment } from '../../hooks/useIncidentComments';
import useAppStore from '../../store/useAppStore';
import { incidentsApi } from '../../services/api';
import useSafetyStore from '../../store/useSafetyStore';


/* ── Media viewer ────────────────────────────────────────── */
function MediaGallery({ mediaMeta = [], mediaUrls = [] }) {
  const [idx, setIdx] = useState(0);
  const { lowData, quality } = useSafetyStore();
  const low = lowData === 'on' || lowData === 'auto' && quality !== 'strong';
  const [revealed, setRevealed] = useState({});

  // Build unified media list
  const items = mediaMeta.length > 0
    ? mediaMeta
    : mediaUrls.map(url => ({ url, thumbnail: url, type: 'image', isSensitive: false }));

  if (!items.length) return null;

  const current = items[idx];
  const isHidden = (current.isSensitive || low) && !revealed[idx];

  return (
    <div className="space-y-2">
      <div className="micro-label flex items-center gap-2">
        MEDIA EVIDENCE
        <span className="text-foreground/65">({items.length} file{items.length > 1 ? 's' : ''})</span>
      </div>

      {/* Main viewer */}
      <div className="relative rounded-xl overflow-hidden bg-foreground/5 aspect-video">
        {isHidden ? <div className="w-full h-full bg-surface-2" /> : current.type === 'audio' ? <audio aria-label="Incident audio recording" controls preload="none" src={current.url} className="w-full h-full" /> : current.type === 'video' ? <video aria-label="Incident video" controls preload="none" src={current.url} className="w-full h-full" /> : <img loading="lazy" src={current.thumbnail || current.url} alt="Incident evidence, unverified" className="w-full h-full object-cover" />}


        {/* Blur overlay / reveal */}
        {(current.isSensitive || low) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            {isHidden ? (
              <>
                <span className="text-xs text-red-300 bg-red-500/20 border border-red-500/30 px-2 py-0.5 rounded-full">
                  Unreviewed media / data saving
                </span>
                <button
                  onClick={() => setRevealed(r => ({ ...r, [idx]: true }))}
                  className="flex items-center gap-1.5 text-xs text-foreground/70 hover:text-foreground bg-black/40 px-3 py-1.5 rounded-xl transition-all"
                >
                  <Eye className="w-3.5 h-3.5" /> Click to reveal
                </button>
              </>
            ) : (
              <button
                onClick={() => setRevealed(r => ({ ...r, [idx]: false }))}
                className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/50 flex items-center justify-center text-foreground/60 hover:text-foreground"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Navigation arrows */}
        {items.length > 1 && (
          <>
            <button onClick={() => setIdx(i => Math.max(0, i - 1))}
              className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-black/50 flex items-center justify-center text-foreground/80 hover:text-foreground disabled:opacity-30"
              disabled={idx === 0}>
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={() => setIdx(i => Math.min(items.length - 1, i + 1))}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-black/50 flex items-center justify-center text-foreground/80 hover:text-foreground disabled:opacity-30"
              disabled={idx === items.length - 1}>
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {/* Thumbnails */}
      {items.length > 1 && (
        <div className="flex gap-1.5">
          {items.map((m, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              className={`w-12 h-9 rounded-lg overflow-hidden border-2 transition-all
                ${i === idx ? 'border-primary scale-105' : 'border-border/15 hover:border-border/30'}`}
            >
              <span className="text-xs text-foreground">{m.type || 'Media'} {i + 1}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── AI confidence badge ─────────────────────────────────── */
function AiConfidence({ score, riskLevel }) {
  if (score === null || score === undefined) return null;
  const pct = Math.round(score * 100);
  const color = riskLevel === 'high' ? '#ef4444' : riskLevel === 'medium' ? '#f59e0b' : '#10b981';

  return (
    <div className="flex items-center gap-2 bg-foreground/5 rounded-xl p-2.5">
      <Brain className="w-3.5 h-3.5 text-primary flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-0.5">
          <span className="micro-label">AI CONFIDENCE</span>
          <span className="text-[10px] font-bold" style={{ color }}>{pct}%</span>
        </div>
        <div className="h-1 bg-foreground/10 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
        </div>
      </div>
      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full"
        style={{ backgroundColor: `${color}20`, color }}>
        {riskLevel}
      </span>
    </div>
  );
}

/* ── Animated vote count ─────────────────────────────────── */
function AnimatedCount({ value }) {
  return (
    <AnimatePresence mode="popLayout">
      <motion.span
        key={value}
        initial={{ y: -8, opacity: 0, scale: 0.7 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 8, opacity: 0, scale: 0.7 }}
        transition={{ type: 'spring', stiffness: 500, damping: 25 }}
        className="text-xs tabular-nums inline-block min-w-[1ch] text-center"
      >
        {value}
      </motion.span>
    </AnimatePresence>
  );
}

function CommentItem({
  comment,
  isReply = false,
  currentUser,
  isAuthenticated,
  onReply,
  onDelete,
  onFlag,
  onModerate,
  onEdit,
  pending,
}) {
  const commentUserId = (comment.userId?._id || comment.userId)?.toString?.() || null;
  const currentUserId = (currentUser?._id || currentUser?.id)?.toString?.() || null;
  const canDelete = !!currentUser && (commentUserId === currentUserId || ['moderator', 'admin'].includes(currentUser.role));
  const canModerate = ['moderator', 'admin'].includes(currentUser?.role);

  return (
    <div className={`rounded-xl border border-border/10 bg-foreground/5 p-2.5 ${isReply ? 'ml-5 mt-2' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] text-foreground/80 font-semibold truncate">{comment.userId?.name || 'Anonymous'}</div>
          <div className="text-[10px] text-foreground/65">{timeAgo(comment.createdAt)}</div>
        </div>
        {comment._pending && <span className="text-[9px] text-amber-300">Sending...</span>}
      </div>

      <div className="text-xs text-foreground/75 mt-1.5 leading-relaxed">
        {comment.isHidden ? (
          <span className="italic text-foreground/65">
            {comment.hiddenReason ? `Comment hidden: ${comment.hiddenReason}` : 'Comment hidden by moderation.'}
          </span>
        ) : (
          comment.text
        )}
      </div>

      {!comment.isHidden && (
        <div className="mt-2 flex items-center gap-3 text-[10px] text-foreground/65">
          {isAuthenticated && !isReply && (
            <button
              onClick={() => onReply(comment)}
              className="inline-flex items-center gap-1 hover:text-primary transition-colors"
            >
              <CornerDownRight className="w-3 h-3" /> Reply
            </button>
          )}

          {isAuthenticated && (
            <button
              onClick={() => onFlag(comment)}
              disabled={pending}
              className="inline-flex items-center gap-1 hover:text-amber-300 transition-colors disabled:opacity-50"
            >
              <Flag className="w-3 h-3" /> {comment.isFlaggedByMe ? 'Unflag' : 'Flag'}
            </button>
          )}

          {canDelete && (
            <button
              onClick={() => onDelete(comment)}
              className="inline-flex items-center gap-1 hover:text-red-300 transition-colors"
            >
              <Trash2 className="w-3 h-3" /> Delete
            </button>
          )}

          {canDelete && !isReply && (
            <button
              onClick={() => onEdit(comment)}
              className="inline-flex items-center gap-1 hover:text-blue-300 transition-colors"
            >
              Edit
            </button>
          )}

          {canModerate && (
            <button
              onClick={() => onModerate(comment, comment.isHidden ? 'restore' : 'hide')}
              className="inline-flex items-center gap-1 hover:text-emerald-300 transition-colors"
            >
              {comment.isHidden ? 'Restore' : 'Hide'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Main component ──────────────────────────────────────── */
export default function IncidentDetailPanel({ onClose }) {
  const selectedId = useAppStore(state => state.selectedIncident?.id || state.selectedIncident?._id);
  useEffect(() => {
    if (!selectedId || navigator.onLine === false) return;
    let active = true;
    incidentsApi.getById(selectedId).then(result => {
      const state = useAppStore.getState();
      if (active && result.incident && String(state.selectedIncident?.id || state.selectedIncident?._id) === String(selectedId)) state.setSelectedIncident({ ...state.selectedIncident, ...result.incident });
    }).catch(() => { /* Retain the timestamped compact snapshot when details are unavailable. */ });
    return () => { active = false; };
  }, [selectedId]);
  // Read directly from store so optimistic updates are reflected instantly
  const incident = useAppStore((s) => s.selectedIncident);
  const { isAuthenticated, user } = useAppStore();
  const voteMutation = useVoteIncident();
  const confirmMutation = useConfirmIncident();
  const deleteMutation = useDeleteIncident();
  const createCommentMutation = useCreateComment();
  const deleteCommentMutation = useDeleteComment();
  const editCommentMutation = useEditComment();
  const flagCommentMutation = useFlagComment();
  const moderateCommentMutation = useModerateComment();
  const cat = getCategory(incident?.category);
  const incidentId = incident?.id || incident?._id;
  const [commentPage, setCommentPage] = useState(1);
  const [editingComment, setEditingComment] = useState(null);
  const { data: commentsData } = useIncidentComments(incidentId, commentPage, 20);
  const comments = useAppStore((s) => s.incidentComments[incidentId] || commentsData?.comments || []);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState(null);

  useEffect(() => {
    setCommentText('');
    setReplyTo(null);
    setEditingComment(null);
    setCommentPage(1);
  }, [incidentId]);

  const commentCount = useMemo(() => {
    if (typeof incident?.commentCount === 'number') return incident.commentCount;
    return comments.reduce((acc, c) => acc + 1 + (c.replies?.length || 0), 0);
  }, [incident?.commentCount, comments]);

  const isOwner = user && incident &&
    (incident.userId?._id === user._id || incident.userId === user._id || incident.userId === user.id);

  const handleVote = (voteType) => {
    if (!isAuthenticated || !incident) return;
    voteMutation.mutate({ id: incident.id || incident._id, voteType });
  };

  const handleSendComment = () => {
    if (!isAuthenticated || !incidentId) return;
    const text = commentText.trim();
    if (text.length < 3) return;

    createCommentMutation.mutate({
      incidentId,
      text,
      parentCommentId: replyTo?._id || null,
    });

    setCommentText('');
    setReplyTo(null);
  };

  const handleEditComment = (comment) => {
    setEditingComment(comment);
    setReplyTo(null);
    setCommentText(comment.text || '');
  };

  const handleSubmitEdit = () => {
    if (!editingComment || !incidentId) return;
    const text = commentText.trim();
    if (text.length < 3) return;

    editCommentMutation.mutate({
      incidentId,
      commentId: editingComment._id || editingComment.id,
      text,
    });

    setEditingComment(null);
    setCommentText('');
  };

  return (
    <AppDrawer open={!!incident} onClose={onClose} label="details">
      {incident && <>
          <div className="drawer-surface bg-surface border border-border/10 rounded-2xl shadow-card overflow-hidden max-h-[calc(100vh-5rem)] flex flex-col">
            {/* Header */}
            <div className="relative p-4 border-b border-border/8 flex-shrink-0"
              style={{ background: `linear-gradient(135deg, ${cat?.color || '#3B82F6'}18, transparent)` }}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <span className="text-2xl">{cat?.icon || '📍'}</span>
                  <div className="min-w-0">
                    <h3 className="incident-title text-foreground font-bold text-sm truncate">{incident.title}</h3>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <CategoryBadge {...cat} />
                      <SeverityBadge severity={incident.severity} />
                      {incident.isVerified && (
                        <span className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                          <Shield className="w-2.5 h-2.5" /> Verified
                        </span>
                      )}
                      {!incident.isVerified && (incident.needsReview || incident.metadata?.needsReview) && (
                        <span title="An automated check flagged this report; a moderator has not reviewed it yet."
                          className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25">
                          Under review
                        </span>
                      )}
                    </div>
                  </div>
                </div>

              </div>
            </div>

            {/* Scrollable body */}
            <div className="overflow-y-auto scrollbar-thin flex-1 p-4 space-y-3">
              {/* Meta row */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="flex items-center gap-1.5 text-foreground/65 text-xs">
                  <MapPin className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">{incident.address || incident.city || 'Unknown'}</span>
                </div>
                <div className="flex items-center gap-1.5 text-foreground/65 text-xs">
                  <Clock className="w-3 h-3 flex-shrink-0" />
                  <span>{timeAgo(incident.created_at || incident.createdAt)}</span>
                </div>
                <div className="flex items-center gap-1.5 text-foreground/65 text-xs col-span-2">
                  <User className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate">{incident.reporter_name || 'Anonymous'}</span>
                  {incident.reporter_trust && (
                    <span className="text-primary text-[9px] font-semibold ml-auto">
                      Trust {incident.reporter_trust}
                    </span>
                  )}
                </div>
              </div>

              {/* Last updated */}
              <div className="text-[9px] text-foreground/65 flex items-center gap-1">
                <span className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
                Updated {timeAgo(incident.updatedAt || incident.created_at)}
              </div>

              {/* Description */}
              {incident.description && (
                <p className="text-foreground/70 text-xs leading-relaxed border-l-2 border-border/10 pl-3">
                  {incident.description}
                </p>
              )}

              {/* AI Confidence */}
              <AiConfidence
                score={incident.aiConfidence ?? incident.ai_confidence}
                riskLevel={incident.riskLevel ?? incident.risk_level}
              />

              {/* Media gallery */}
              <MediaGallery
                mediaMeta={incident.mediaMeta || incident.media_meta || []}
                mediaUrls={incident.mediaUrls || incident.media_urls || []}
              />

              {/* AI Tags */}
              {(incident.aiTags?.length > 0 || incident.ai_tags?.length > 0) && (
                <div className="flex flex-wrap gap-1.5">
                  {(incident.aiTags || incident.ai_tags || []).map(tag => (
                    <span key={tag} className="text-[9px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Comments */}
              <div className="space-y-2 pt-2 border-t border-border/8">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-foreground/70 font-semibold">
                    <MessageSquare className="w-3.5 h-3.5" />
                    Comments ({commentCount})
                  </div>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {comments.length === 0 && (
                    <div className="text-[11px] text-foreground/65">No comments yet. Share an update to help others.</div>
                  )}

                  {comments.map((comment) => (
                    <div key={comment._id || comment.id}>
                      <CommentItem
                        comment={comment}
                        currentUser={user}
                        isAuthenticated={isAuthenticated}
                        onReply={(c) => setReplyTo(c)}
                        onDelete={(c) => deleteCommentMutation.mutate({ incidentId, commentId: c._id || c.id })}
                        onFlag={(c) => flagCommentMutation.mutate({ incidentId, commentId: c._id || c.id })}
                        onModerate={(c, action) => moderateCommentMutation.mutate({ incidentId, commentId: c._id || c.id, action })}
                        onEdit={handleEditComment}
                        pending={flagCommentMutation.isPending || deleteCommentMutation.isPending || moderateCommentMutation.isPending}
                      />

                      {(comment.replies || []).map((reply) => (
                        <CommentItem
                          key={reply._id || reply.id}
                          comment={reply}
                          isReply
                          currentUser={user}
                          isAuthenticated={isAuthenticated}
                          onReply={() => {}}
                          onDelete={(c) => deleteCommentMutation.mutate({ incidentId, commentId: c._id || c.id })}
                          onFlag={(c) => flagCommentMutation.mutate({ incidentId, commentId: c._id || c.id })}
                          onModerate={(c, action) => moderateCommentMutation.mutate({ incidentId, commentId: c._id || c.id, action })}
                          onEdit={() => {}}
                          pending={flagCommentMutation.isPending || deleteCommentMutation.isPending || moderateCommentMutation.isPending}
                        />
                      ))}
                    </div>
                  ))}
                </div>

                {commentsData?.hasMore && (
                  <button
                    onClick={() => setCommentPage((p) => p + 1)}
                    className="w-full text-[10px] text-primary/90 hover:text-primary border border-primary/15 rounded-xl py-2 bg-primary/5"
                  >
                    Load more comments
                  </button>
                )}

                {isAuthenticated ? (
                  <div className="space-y-1.5">
                    {replyTo && (
                      <div className="text-[10px] text-primary flex items-center justify-between">
                        <span>Replying to {replyTo.userId?.name || 'user'}</span>
                        <button onClick={() => setReplyTo(null)} className="text-foreground/65 hover:text-foreground/75">Cancel</button>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <input
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSendComment();
                          }
                        }}
                        placeholder={replyTo ? 'Write a reply...' : 'Add a comment...'}
                        className="flex-1 bg-foreground/5 border border-border/10 rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-foreground/65 outline-none focus:border-primary/40"
                        maxLength={500}
                      />
                      <button
                        onClick={editingComment ? handleSubmitEdit : handleSendComment}
                        disabled={createCommentMutation.isPending || editCommentMutation.isPending || commentText.trim().length < 3}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-primary/20 text-primary border border-primary/30 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {editingComment && (
                      <div className="flex items-center justify-between text-[10px] text-foreground/65">
                        <span>Editing comment</span>
                        <button onClick={() => { setEditingComment(null); setCommentText(''); }} className="hover:text-foreground/70">Cancel edit</button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[10px] text-foreground/65">Sign in to join incident discussion.</p>
                )}
              </div>

              {/* ── Votes ─────────────────────────────────── */}
              <div className="flex items-center gap-2 pt-2 border-t border-border/8">
                {/* Upvote */}
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={() => handleVote('up')}
                  aria-label="Upvote report"
                  disabled={!isAuthenticated || voteMutation.isPending}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-semibold text-xs transition-all duration-200
                    disabled:opacity-50 disabled:cursor-not-allowed
                    ${incident._userVote === 'up'
                      ? 'bg-emerald-400/20 border border-emerald-400/40 text-emerald-400'
                      : 'bg-transparent hover:bg-emerald-400/10 text-emerald-400/70 hover:text-emerald-400 border border-transparent hover:border-emerald-400/20'
                    }`}
                >
                  <motion.div
                    key={`up-${incident._userVote === 'up'}`}
                    initial={{ scale: 1 }}
                    animate={incident._userVote === 'up' ? { scale: [1, 1.4, 1], rotate: [0, -15, 0] } : {}}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </motion.div>
                  <AnimatedCount value={incident.upvotes || 0} />
                </motion.button>

                {/* Downvote */}
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={() => handleVote('down')}
                  aria-label="Downvote report"
                  disabled={!isAuthenticated || voteMutation.isPending}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-semibold text-xs transition-all duration-200
                    disabled:opacity-50 disabled:cursor-not-allowed
                    ${incident._userVote === 'down'
                      ? 'bg-red-400/20 border border-red-400/40 text-red-400'
                      : 'bg-transparent hover:bg-red-400/10 text-red-400/70 hover:text-red-400 border border-transparent hover:border-red-400/20'
                    }`}
                >
                  <motion.div
                    key={`down-${incident._userVote === 'down'}`}
                    initial={{ scale: 1 }}
                    animate={incident._userVote === 'down' ? { scale: [1, 1.4, 1], rotate: [0, 15, 0] } : {}}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </motion.div>
                  <AnimatedCount value={incident.downvotes || 0} />
                </motion.button>
              </div>

              {/* ── Confirm still happening ───────────────── */}
              {isAuthenticated && (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  whileHover={{ scale: 1.01 }}
                  onClick={() => confirmMutation.mutate(incident.id || incident._id)}
                  disabled={confirmMutation.isPending}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-semibold text-xs
                    text-amber-400 hover:bg-amber-400/10 border border-amber-400/20 hover:border-amber-400/40
                    transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <motion.div
                    animate={confirmMutation.isPending ? { rotate: 360 } : {}}
                    transition={confirmMutation.isPending ? { repeat: Infinity, duration: 0.8, ease: 'linear' } : {}}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </motion.div>
                  <span>
                    Still Happening
                    {(incident.confirmCount || 0) > 0 && (
                      <motion.span
                        key={incident.confirmCount}
                        initial={{ opacity: 0, scale: 0.5 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="ml-1"
                      >
                        · {incident.confirmCount} confirmed
                      </motion.span>
                    )}
                  </span>
                </motion.button>
              )}

              {/* ── Delete Report (Owner Only) ─────────────── */}
              {isOwner && (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  whileHover={{ scale: 1.01 }}
                  onClick={() => {
                    if (window.confirm('Are you sure you want to delete this report?')) {
                      deleteMutation.mutate(incident.id || incident._id);
                    }
                  }}
                  disabled={deleteMutation.isPending}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl font-semibold text-xs
                    text-red-400 hover:bg-red-400/10 border border-red-400/20 hover:border-red-400/40
                    transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed mt-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Report</span>
                </motion.button>
              )}

              {!isAuthenticated && (
                <p className="text-center text-foreground/65 text-[9px]">Sign in to vote or confirm</p>
              )}
            </div>
          </div>
      </>}
    </AppDrawer>
  );
}
