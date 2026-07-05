import { Injectable, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Observable } from 'rxjs';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext): boolean | Promise<boolean> | Observable<boolean> {
    return super.canActivate(context);
  }

  handleRequest(err: any, user: any, info: any) {
    if (err || !user) {
      if (err) {
        console.error('[JWT Guard] Error:', err.message || err);
      }
      if (info) {
        console.error('[JWT Guard] Info:', info.message || info);
      }
      if (!user) {
        console.error('[JWT Guard] No user returned from validation');
      }
      throw err || new UnauthorizedException(info?.message || 'Invalid or missing token');
    }
    return user;
  }
}

