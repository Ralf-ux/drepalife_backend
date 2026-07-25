import mongoose, { Schema } from "mongoose";

const ratingSchema = new Schema(
  {
    expertId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
    patientId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "" },
  },
  { timestamps: true }
);

// One rating per patient per expert
ratingSchema.index({ expertId: 1, patientId: 1 }, { unique: true });

export default mongoose.model("Rating", ratingSchema);
