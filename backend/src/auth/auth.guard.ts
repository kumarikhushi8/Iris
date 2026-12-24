import {
  CanActivate, ExecutionContext, Injectable, Logger, ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { UsersService } from "../users/users.service";
import { IS_PUBLIC, IrisUser } from "./current-user.decorator";
import { verifyToken } from "./verify-token";

const MIN_SECRET_LENGTH = 32;

// Satisfies: FR-1
// Runs before every route that is not marked @Public().
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger(AuthGuard.name);
  private readonly secret: string | null;

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService,
    private readonly users: UsersService,
  ) {
    const secret = config.get<string>("IRIS_API_SECRET") ?? "";
    this.secret = secret.length >= MIN_SECRET_LENGTH ? secret : null;
    if (!this.secret) {
      this.logger.error(`IRIS_API_SECRET is missing or shorter than ${MIN_SECRET_LENGTH} characters: nobody can sign in.`);
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()])) return true;
    if (!this.secret) throw new ServiceUnavailableException("Sign-in is not set up on the Iris server");

    const request = context.switchToHttp().getRequest();
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    const claims = token && verifyToken(token, this.secret);
    if (!claims) throw new UnauthorizedException("Please sign in again");

    const id = await this.users.resolve({ githubId: claims.sub, name: claims.name, email: claims.email });
    request.user = { id, githubId: claims.sub, login: claims.login } satisfies IrisUser;
    return true;
  }
}
