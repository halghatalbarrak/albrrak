-- إنشاء enums لملاحظات المعلّم
CREATE TYPE "NoteCategory" AS ENUM ('BEHAVIOR', 'HIFZ', 'ABSENCE', 'EXCELLENCE', 'OTHER');
CREATE TYPE "NoteStatus" AS ENUM ('NEW', 'INTERNAL', 'SENT_TO_GUARDIAN');
