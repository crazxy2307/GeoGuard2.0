export const ownerOf = user => String(user?._id || user?.id || 'guest');
