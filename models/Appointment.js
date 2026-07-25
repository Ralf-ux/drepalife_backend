import mongoose, { Schema } from "mongoose";

const appointmentSchema = new Schema(
  {
    expertId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
    patientId: { type: Schema.Types.ObjectId, ref: "Users", required: true },
    patientName: { type: String, required: true },
    date: { type: String, required: true },
    time: { type: String, required: true },
    reason: { type: String, required: true },
    type: {
      type: String,
      enum: ["chat", "call", "video"],
      default: "chat",
    },
    status: {
      type: String,
      enum: ["pending", "confirmed", "done", "cancelled"],
      default: "pending",
    },
  },
  { timestamps: true }
);

export default mongoose.model("Appointment", appointmentSchema);
