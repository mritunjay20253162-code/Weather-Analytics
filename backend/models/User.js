import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    firebaseUid: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    },
    name: {
      type: String,
      default: '',
      trim: true
    },
    email: {
      type: String,
      default: '',
      trim: true,
      lowercase: true
    },
    phone: {
      type: String,
      default: '',
      trim: true
    },
    passwordHash: {
      type: String,
      default: ''
    },
    passwordSalt: {
      type: String,
      default: ''
    },
    authProvider: {
      type: String,
      enum: ['local', 'google', 'both'],
      default: 'local'
    },
    resetCodeHash: {
      type: String,
      default: null
    },
    resetCodeExpires: {
      type: Date,
      default: null
    },
    photoURL: {
      type: String,
      default: ''
    },
    role: {
      type: String,
      default: 'user',
      enum: ['user', 'admin']
    }
  },
  {
    timestamps: true
  }
);

// Unique non-empty email and phone constraints (allows phone-only or email-only accounts)
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string', $gt: '' } } }
);
userSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string', $gt: '' } } }
);

const User = mongoose.model('User', userSchema);

export default User;
