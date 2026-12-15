-- Add optional sectionId to TeacherAssignment so SubjectTeacher and HomeRoomTeacher
-- assignments can be scoped per section within the same class.
ALTER TABLE "public"."TeacherAssignment" ADD COLUMN IF NOT EXISTS "sectionId" TEXT;

CREATE INDEX IF NOT EXISTS "TeacherAssignment_sectionId_idx"
  ON "public"."TeacherAssignment"("sectionId");

CREATE INDEX IF NOT EXISTS "TeacherAssignment_classId_sectionId_subjectId_academicYearId_idx"
  ON "public"."TeacherAssignment"("classId", "sectionId", "subjectId", "academicYearId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TeacherAssignment_sectionId_fkey'
  ) THEN
    ALTER TABLE "public"."TeacherAssignment"
      ADD CONSTRAINT "TeacherAssignment_sectionId_fkey"
      FOREIGN KEY ("sectionId") REFERENCES "public"."Section"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
