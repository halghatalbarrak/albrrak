-- §٣٠: رمز ٤ أرقام مُخزَّن hash — للطلاب وأولياء الأمور والمانحين والحفّاظ.
-- الكادر يستعمل كلمة سرّ كاملة (بلا pinHash). pinHash = sha256(pin).
-- بعد ٥ محاولات خاطئة يُقفل ١٥ دقيقة (يُفرَض في الخادم).
ALTER TABLE "ActivationLink" ADD COLUMN "pinHash" TEXT;
