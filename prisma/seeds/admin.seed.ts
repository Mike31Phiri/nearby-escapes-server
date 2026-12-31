import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';

dotenv.config();

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  const hashed = await bcrypt.hash('mike31phiri@nearbyescapes', 10);
  const admin = await prisma.user.upsert({
    where: { email: 'mike31phiri@nearbyescapes.com' },
    update: {
      password: hashed,
      name: 'Mike Phiri',
      role: 'ADMIN',
      isVerified: true,
      verificationStatus: 'VERIFIED',
      verificationCode: null,
      verificationCodeExpiry: null,
    },
    create: {
      email: 'mike31phiri@nearbyescapes.com',
      password: hashed,
      name: 'Mike Phiri',
      role: 'ADMIN',
      isVerified: true,
      verificationStatus: 'VERIFIED',
    },
  });

  console.log(`Seed admin ready: ${admin.email}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
