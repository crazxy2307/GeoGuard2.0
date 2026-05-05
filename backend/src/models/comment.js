const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    parentCommentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null, index: true },
    text: { type: String, required: true, trim: true, minlength: 3, maxlength: 500 },
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    flags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    flagCount: { type: Number, default: 0, min: 0 },
    isHidden: { type: Boolean, default: false, index: true },
    hiddenReason: { type: String, default: null },
    relevanceVerdict: { type: String, enum: ['relevant', 'borderline', 'off_topic', 'spam'], default: null, index: true },
    relevanceScore: { type: Number, min: 0, max: 1, default: null },
    trustPenalized: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null, index: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (_, obj) => {
        delete obj.__v;
        return obj;
      },
    },
  }
);

commentSchema.index({ incidentId: 1, createdAt: -1 });
commentSchema.index({ parentCommentId: 1, createdAt: 1 });
commentSchema.index({ isHidden: 1, flagCount: -1 });

commentSchema.statics.canEdit = function canEdit(comment, user) {
  if (!user) return false;
  const isOwner = comment.userId?.toString() === user._id?.toString();
  const isModerator = ['moderator', 'admin'].includes(user.role);
  return isOwner || isModerator;
};

const Comment = mongoose.model('Comment', commentSchema);

module.exports = Comment;
