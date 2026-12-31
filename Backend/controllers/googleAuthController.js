const passport = require('passport');
const AuthUtils = require('../utils/auth');
const prisma = require('../config/database');

class GoogleAuthController {
  static googleAuth = passport.authenticate('google', {
    scope: ['profile', 'email']
  });

  static async googleCallback(req, res) {
    passport.authenticate('google', { session: false }, async (err, user, info) => {
      try {
        if (err) {
          console.error('Google OAuth error:', err);
          return res.redirect(`${process.env.CLIENT_URL}/auth/error?message=Authentication failed`);
        }

        if (!user) {
          return res.redirect(`${process.env.CLIENT_URL}/auth/error?message=Authentication failed`);
        }

        const tokenPayload = AuthUtils.createTokenPayload(user);
        const { accessToken, refreshToken } = AuthUtils.generateTokens(tokenPayload);

        await AuthUtils.saveRefreshToken(user.id, refreshToken);

        res.cookie('accessToken', accessToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          maxAge: 15 * 60 * 1000,
          sameSite: 'lax'
        });

        res.cookie('refreshToken', refreshToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          maxAge: 7 * 24 * 60 * 60 * 1000,
          sameSite: 'lax'
        });

        const redirectUrl = `${process.env.CLIENT_URL}/auth/success`;
        
        res.redirect(redirectUrl);


      } catch (error) {
        console.error('Google callback error:', error);
        res.redirect(`${process.env.CLIENT_URL}/auth/error?message=Authentication failed`);
      }
    })(req, res);
  }

  static async unlinkGoogle(req, res) {
    try {
      const userId = req.user.id;
      
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });

      if (!user.password && user.provider === 'GOOGLE') {
        return res.status(400).json({
          success: false,
          message: 'Cannot unlink Google account. Please set a password first to maintain account access.'
        });
      }

      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
          googleId: null,
          ...(user.provider === 'GOOGLE' && { provider: 'LOCAL' })
        }
      });

      res.json({
        success: true,
        message: 'Google account unlinked successfully',
        data: {
          user: AuthUtils.sanitizeUser(updatedUser)
        }
      });
    } catch (error) {
      console.error('Unlink Google error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to unlink Google account'
      });
    }
  }

  static async getGoogleAuthStatus(req, res) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: {
          id: true,
          googleId: true,
          provider: true,
          password: true
        }
      });

      res.json({
        success: true,
        data: {
          isLinked: !!user.googleId,
          provider: user.provider,
          hasPassword: !!user.password,
          canUnlink: !!(user.password || user.provider !== 'GOOGLE')
        }
      });
    } catch (error) {
      console.error('Get Google auth status error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to get Google auth status'
      });
    }
  }
}

module.exports = GoogleAuthController;
