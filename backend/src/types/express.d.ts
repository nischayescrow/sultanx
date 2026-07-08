import { FindByIdFullUserType } from '../modules/user/types/user.type';
import * as express from 'express';
import { SessionHash } from '../modules/auth/auth.service';
import { findByIdResType } from '../modules/user/types/user.type';

declare global {
  namespace Express {
    interface Request {
      user: string;
      session: string;
    }
  }
}
