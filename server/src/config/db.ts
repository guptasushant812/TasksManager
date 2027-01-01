import dns from 'dns';
import mongoose from 'mongoose';

export async function connectDB(): Promise<void> {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://localhost:27017/taskmanager';
  try {
    await mongoose.connect(uri);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const isSrvDnsError =
      uri.startsWith('mongodb+srv://') && /querySrv\s+(ECONNREFUSED|ETIMEOUT|ENOTFOUND)/i.test(message);
    if (!isSrvDnsError) {
      console.error('❌  MongoDB connection error:', message);
      process.exit(1);
    }

    // Fallback to public DNS resolvers when local/ISP DNS refuses SRV lookups
    try {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(uri);
    } catch (retryErr) {
      console.error('❌  MongoDB connection error:', retryErr instanceof Error ? retryErr.message : retryErr);
      process.exit(1);
    }
  }

  const host = mongoose.connection.host || 'cluster';
  const dbName = mongoose.connection.name || 'taskmanager';
  console.log(`✅  MongoDB connected successfully [Host: ${host}, DB: ${dbName}]`);
}
