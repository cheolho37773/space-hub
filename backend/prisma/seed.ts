import { readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';

const config = readRuntimeConfig(process.env);
const prisma = new PrismaService(config);
try {
  await prisma.foundationProbe.upsert({
    where: { id: 'F02' },
    create: { id: 'F02', marker: config.marker },
    update: { marker: config.marker }
  });
  console.log(JSON.stringify({ event: 'SYNTHETIC_SEED_READY', target: config.target }));
} catch {
  console.error('Synthetic seed failed; database details hidden');
  process.exitCode = 1;

}
finally {
  await prisma.$disconnect();

}
