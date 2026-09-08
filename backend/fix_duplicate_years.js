/**
 * Fix: Multiple simultaneously active academic years with branchId=NULL
 * are causing getClasses to resolve a different year than the one used during createClass.
 * 
 * This script keeps only the OLDEST active year (the one classes were created under)
 * and deactivates the duplicates.
 */
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const years = await prisma.academicYear.findMany({
    select: { id: true, year: true, branchId: true, isActive: true, createdAt: true },
    orderBy: { createdAt: 'asc' }
  });
  console.log('=== ALL ACADEMIC YEARS (oldest first) ===');
  years.forEach(y => console.log(`  id="${y.id}" year="${y.year}" branchId="${y.branchId}" isActive=${y.isActive} createdAt=${y.createdAt}`));

  // Find how many classes exist per academic year
  const classCounts = await prisma.class.groupBy({
    by: ['academicYearId'],
    _count: { id: true }
  });
  console.log('\n=== CLASSES PER ACADEMIC YEAR ===');
  classCounts.forEach(c => console.log(`  academicYearId="${c.academicYearId}" count=${c._count.id}`));

  // Find the active years with branchId=NULL
  const activeGlobalYears = years.filter(y => y.isActive && y.branchId === null);
  console.log(`\nFound ${activeGlobalYears.length} active global academic years`);

  if (activeGlobalYears.length <= 1) {
    console.log('No duplicates — nothing to fix.');
    return;
  }

  // The year that has classes attached to it should be kept active.
  // Find which year ID is used by classes.
  const classYearIds = new Set(classCounts.map(c => c.academicYearId));
  
  // Keep the year that has classes; if multiple have classes, keep the oldest
  const yearWithClasses = activeGlobalYears.find(y => classYearIds.has(y.id));
  const keepYear = yearWithClasses || activeGlobalYears[0]; // oldest by default
  
  const toDeactivate = activeGlobalYears.filter(y => y.id !== keepYear.id);
  
  console.log(`\nKeeping active: id="${keepYear.id}" year="${keepYear.year}"`);
  console.log(`Deactivating ${toDeactivate.length} duplicate years:`);
  toDeactivate.forEach(y => console.log(`  - id="${y.id}" year="${y.year}"`));

  for (const y of toDeactivate) {
    await prisma.academicYear.update({
      where: { id: y.id },
      data: { isActive: false }
    });
    console.log(`  ✅ Deactivated id="${y.id}"`);
  }

  console.log('\n✅ Done! Only one global active academic year remains.');
  console.log(`   Active year: id="${keepYear.id}" year="${keepYear.year}"`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
