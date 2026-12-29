import mongoose from 'mongoose';
import dns from 'dns';

export const isMongoConnected = () => mongoose.connection.readyState === 1;

const connectDB = async () => {
  try {
    const mongoURI = process.env.MONGODB_URI;
    const isConfigured = Boolean(
      mongoURI &&
      mongoURI !== 'YOUR_MONGODB_CONNECTION_STRING' &&
      !mongoURI.includes('<db_password>') &&
      !mongoURI.includes('<username>') &&
      !mongoURI.includes('<password>')
    );
    console.log(`MongoDB URI configured: ${isConfigured}`);

    if (!isConfigured) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '⚠️ Warning: MONGODB_URI is not configured in backend/.env. ' +
          'Running with local JSON dev store (backend/data/local-store.json). ' +
          'Configure MONGODB_URI to connect to MongoDB Atlas.'
        );
      } else {
        console.warn('⚠️ Warning: MONGODB_URI is not configured in backend/.env.');
      }
      return;
    }

    // Configure public DNS servers only for MongoDB Atlas SRV URIs on Windows/Node
    if (mongoURI.startsWith('mongodb+srv://')) {
      try {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
      } catch (dnsErr) {
        console.warn('DNS server override failed, using system resolver:', dnsErr.message);
      }
    }

    // Connect specifically to the 'weather_platform' database
    const conn = await mongoose.connect(mongoURI, {
      dbName: 'weather_platform',
      serverSelectionTimeoutMS: 8000
    });

    console.log('MongoDB connected successfully');
    console.log(`Database name: ${conn.connection.name}`);
    return conn;
  } catch (error) {
    console.error(`MongoDB connection error: ${error.message}`);
    throw error;
  }
};

export default connectDB;
