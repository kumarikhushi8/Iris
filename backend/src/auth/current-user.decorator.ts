import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";

/** Who is calling, proven by their token. Set by AuthGuard. */
export interface IrisUser {
  id: string;
  githubId: string;
  login: string;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): IrisUser => context.switchToHttp().getRequest().user,
);

export const IS_PUBLIC = "isPublic";
/** Skips the sign-in check. For callers that prove themselves another way, or need no proof. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
