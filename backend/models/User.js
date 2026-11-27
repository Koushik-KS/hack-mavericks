import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [80, 'Full name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [254, 'Email address cannot exceed 254 characters'],
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Please enter a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [8, 'Password must be at least 8 characters'],
      select: false,
    },
    role: {
      type: String,
      enum: ['student', 'researcher', 'educator'],
      default: 'student',
    },
    learningPreferences: {
      defaultQuizDifficulty: {
        type: String,
        enum: ['easy', 'medium', 'hard'],
        default: 'medium',
      },
      defaultQuizQuestionCount: {
        type: Number,
        min: 3,
        max: 15,
        default: 6,
      },
      defaultQuizTypes: {
        type: String,
        enum: ['mixed', 'mcq', 'short_answer'],
        default: 'mixed',
      },
      studyFocus: {
        type: String,
        trim: true,
        maxlength: 120,
        default: '',
      },
    },
    studyGoals: {
      weeklyQuizTarget: {
        type: Number,
        min: 0,
        max: 50,
        default: 0,
      },
      targetAverageScore: {
        type: Number,
        min: 0,
        max: 100,
        default: 0,
      },
      items: [
        {
          goalId: { type: String, required: true, trim: true },
          title: { type: String, required: true, trim: true, maxlength: 160 },
          targetDate: { type: Date, default: null },
          completed: { type: Boolean, default: false },
          createdAt: { type: Date, default: Date.now },
        },
      ],
    },
    llmSettings: {
      provider: {
        type: String,
        enum: ['gemini'],
        default: 'gemini',
      },
      customGeminiKeyEncrypted: {
        type: String,
        default: '',
        select: false,
      },
      customGeminiKeyLast4: {
        type: String,
        default: '',
      },
      customGeminiKeyUpdatedAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id;
        delete ret._id;
        delete ret.__v;
        delete ret.password;
        if (ret.llmSettings) {
          delete ret.llmSettings.customGeminiKeyEncrypted;
        }
        return ret;
      },
    },
  }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
  return next();
});

userSchema.methods.comparePassword = async function comparePassword(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toSafeObject = function toSafeObject() {
  const prefs = this.learningPreferences || {};
  const goals = this.studyGoals || {};
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    role: this.role,
    learningPreferences: {
      defaultQuizDifficulty: prefs.defaultQuizDifficulty || 'medium',
      defaultQuizQuestionCount: Number(prefs.defaultQuizQuestionCount) || 6,
      defaultQuizTypes: prefs.defaultQuizTypes || 'mixed',
      studyFocus: prefs.studyFocus || '',
    },
    studyGoals: {
      weeklyQuizTarget: Number(goals.weeklyQuizTarget) || 0,
      targetAverageScore: Number(goals.targetAverageScore) || 0,
      items: Array.isArray(goals.items)
        ? goals.items.map((g) => ({
            goalId: g.goalId,
            title: g.title,
            targetDate: g.targetDate || null,
            completed: Boolean(g.completed),
            createdAt: g.createdAt,
          }))
        : [],
    },
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
    llmSettings: {
      provider: this.llmSettings?.provider || 'gemini',
      hasCustomKey: Boolean(this.llmSettings?.customGeminiKeyUpdatedAt),
      customKeyLast4: this.llmSettings?.customGeminiKeyLast4 || '',
      customKeyUpdatedAt: this.llmSettings?.customGeminiKeyUpdatedAt || null,
    },
  };
};

const User = mongoose.model('User', userSchema);

export default User;
