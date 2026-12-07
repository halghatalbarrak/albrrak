-- ج-١٤: إضافة قيمة GROUP إلى enum DisplaySlideKind (منفصلٌ لأنّ ADD VALUE يستلزم معاملةً مستقلّة).
ALTER TYPE "DisplaySlideKind" ADD VALUE IF NOT EXISTS 'GROUP';
