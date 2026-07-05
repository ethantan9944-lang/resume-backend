import './load-env';
import '../mongodb-srv-dns';

import * as mongoose from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserSchema } from '../users/schemas/user.schema';

async function createUser() {
  const email = process.argv[2];
  const password = process.argv[3];

  if (!email || !password) {
    console.error('Usage: npm run create-user <email> <password>');
    process.exit(1);
  }

  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/job-bidding';
  await mongoose.connect(mongoUri);

  const UserModel = mongoose.model('User', UserSchema);

  // Check if user exists
  const existing = await UserModel.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.error(`User with email ${email} already exists`);
    process.exit(1);
  }

  // Create user
  const passwordHash = await bcrypt.hash(password, 10);
  const user = new UserModel({
    email: email.toLowerCase(),
    passwordHash,
  });

  await user.save();
  console.log(`User created successfully: ${email}`);
  await mongoose.disconnect();
}

createUser().catch((error) => {
  console.error('Error creating user:', error);
  process.exit(1);
});

