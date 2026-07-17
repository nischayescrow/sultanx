import type { AuthSessionUser } from "../user/user.slice";

/** Matches backend EmailSignupDto (still snake_case). */
export interface EmailSignUpPayloadType {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
}

export interface AuthLoginResponse {
  message: string;
  access_token: string;
  data: AuthSessionUser;
}
