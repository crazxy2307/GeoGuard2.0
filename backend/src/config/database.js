const mongoose = require('mongoose');

const connectDatabase = async () => {
  const primaryUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/geoguard';
  const localFallbackUri = 'mongodb://127.0.0.1:27017/geoguard';

  mongoose.set('strictQuery', false);

  try {
    await mongoose.connect(primaryUri, {
      maxPoolSize: 20,
      // The driver's default; slow networks can need well over 5s to complete the Atlas TLS handshake.
      serverSelectionTimeoutMS: 30000,
      socketTimeoutMS: 45000,
    });
    console.log('✅ Connected to MongoDB:', mongoose.connection.host);
  } catch (err) {
    if (primaryUri === localFallbackUri || process.env.NODE_ENV !== 'development' || process.env.MONGODB_LOCAL_FALLBACK_ENABLED !== 'true') throw err;
    console.warn(`⚠️  Primary MongoDB unavailable (${err.message}). Falling back to local MongoDB...`);
    await mongoose.connect(localFallbackUri, {
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    console.log('✅ Connected to local fallback MongoDB:', mongoose.connection.host);
  }
};

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️  MongoDB disconnected');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB error:', err.message);
});

module.exports = { connectDatabase, mongoose };
