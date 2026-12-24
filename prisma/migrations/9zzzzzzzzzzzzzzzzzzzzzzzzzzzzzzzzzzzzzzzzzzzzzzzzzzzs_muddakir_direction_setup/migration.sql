-- اتجاه الحفظ: خانةٌ واحدة. الافتراضيّ «من البقرة»، وهو حال الجميع اليوم، فلا يتغيّر أحد.
ALTER TABLE "MuddakirProfile" ADD COLUMN "fromNas" BOOLEAN NOT NULL DEFAULT false;
