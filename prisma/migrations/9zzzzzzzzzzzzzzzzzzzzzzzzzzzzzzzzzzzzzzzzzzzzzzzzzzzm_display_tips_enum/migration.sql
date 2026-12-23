-- §٢٥: نوع شريحة النصيحة النصية — شريحة text أو tip.
-- ADD VALUE يجب في ملف منفصل (لا يصلح مع ALTER TABLE في نفس المعاملة في Prisma).
ALTER TYPE "DisplaySlideKind" ADD VALUE IF NOT EXISTS 'TEXT';
