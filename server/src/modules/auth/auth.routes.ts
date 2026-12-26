import { Router } from 'express';
import {
  forgotPasswordRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  resetPasswordRequestSchema,
} from '@dukaaniq/contracts';
import { authenticate } from '../../middleware/authenticate.js';
import { createAuthRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import {
  forgotPasswordHandler,
  loginHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerHandler,
  resetPasswordHandler,
} from './auth.controller.js';

export const authRouter = Router();

const authLimiter = createAuthRateLimiter();

authRouter.post('/register', authLimiter, validateBody(registerRequestSchema), registerHandler);
authRouter.post('/login', authLimiter, validateBody(loginRequestSchema), loginHandler);
authRouter.post('/refresh', authLimiter, refreshHandler);
authRouter.post('/logout', logoutHandler);
authRouter.get('/me', authenticate, meHandler);
authRouter.post(
  '/forgot-password',
  authLimiter,
  validateBody(forgotPasswordRequestSchema),
  forgotPasswordHandler,
);
authRouter.post(
  '/reset-password',
  authLimiter,
  validateBody(resetPasswordRequestSchema),
  resetPasswordHandler,
);
