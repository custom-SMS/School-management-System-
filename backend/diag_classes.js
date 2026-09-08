const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  // Show all classes with their branchId and academicYearId
  const classes = await prisma.class.findMany({
    select: { id: true, name: true, branchId: true, academicYearId: true, stream: true },
    orderBy: { name: 'asc' }
  });
  console.log('=== CLASSES IN DB ===');
  classes.forEach(c => console.log(`  name="${c.name}" stream="${c.stream}" branchId="${c.branchId}" academicYearId="${c.academicYearId}"`));

  // Show all academic years
  const years = await prisma.academicYear.findMany({
    select: { id: true, year: true, branchId: true, isActive: true }
  });
  console.log('\n=== ACADEMIC YEARS ===');
  years.forEach(y => console.log(`  id="${y.id}" year="${y.year}" branchId="${y.branchId}" isActive=${y.isActive}`));

  // Show all branches
  const branches = await prisma.branch.findMany({
    select: { id: true, name: true }
  });
  console.log('\n=== BRANCHES ===');
  branches.forEach(b => console.log(`  id="${b.id}" name="${b.name}"`));

  // Show admin scopes (branchId in their token)
  const scopes = await prisma.userScope.findMany({
    select: { userId: true, role: true, scopeType: true, branchId: true },
    where: { role: 'Admin' }
  });
  console.log('\n=== ADMIN SCOPES ===');
  scopes.forEach(s => console.log(`  userId="${s.userId}" role="${s.role}" scopeType="${s.scopeType}" branchId="${s.branchId}"`));

  // Cross-reference: for each class, does its branchId+academicYearId match any active year?
  console.log('\n=== MISMATCH CHECK ===');
  for (const c of classes) {
    const year = years.find(y => y.id === c.academicYearId);
    const branch = branches.find(b => b.id === c.branchId);
    console.log(`  Class "${c.name}": branchId=${c.branchId} (${branch?.name || 'NO BRANCH'}), academicYearId=${c.academicYearId} (${year?.year || 'NO YEAR'}, active=${year?.isActive})`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
