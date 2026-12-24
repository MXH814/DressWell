export function member(accessToken: string, refreshToken: string, userId = 'member-1') {
  return {
    tokenType: 'Bearer', accessToken, refreshToken, expiresIn: 3600, confirmationRequired: false,
    user: { userId, email: null, displayName: null, role: 'member' },
  };
}
