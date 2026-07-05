import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../../users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private usersService: UsersService,
    private configService: ConfigService,
  ) {
    const secret = configService.get<string>('JWT_SECRET') || 'your-secret-key';
    console.log('[JWT Strategy] JWT_SECRET loaded:', secret ? 'Yes (length: ' + secret.length + ')' : 'No - using default');
    
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: any) {
    if (!payload || !payload.sub) {
      console.error('[JWT] Invalid token payload:', payload);
      throw new UnauthorizedException('Invalid token payload');
    }
    
    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      console.error('[JWT] User not found for userId:', payload.sub);
      throw new UnauthorizedException('User not found');
    }
    
    return { userId: user._id.toString(), email: user.email };
  }
}

