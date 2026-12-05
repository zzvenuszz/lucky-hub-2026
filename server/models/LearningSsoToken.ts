import mongoose from 'mongoose';

const LearningSsoTokenSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
}, { timestamps: true });

LearningSsoTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const LearningSsoToken = mongoose.model('LearningSsoToken', LearningSsoTokenSchema);
