import mongoose from 'mongoose';

const SaleDraftSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true, default: {} },
}, { timestamps: true });

export const SaleDraft = mongoose.model('SaleDraft', SaleDraftSchema);
