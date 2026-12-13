const test=require('node:test');
const assert=require('node:assert/strict');
const {findContact}=require('../dist/contact-guard');

test('phone numbers are caught however they are written',()=>{
  for(const text of ['0791234567','078 2','07 9-123.45.67','رقمي ٠٧٩١٢٣٤٥٦٧','+962 79 123','00966 55 1234','صفر سبعة تسعة واحد اثنين',
    'صفر سبعة وسبعين اثنين','zero seven nine five','0️⃣7️⃣9️⃣9️⃣','كلمني ع 0 7 8 1','1234567','o79 لا بس صفر دبل سبعة خمسة ثلاثة اربعة']) 
    assert.equal(findContact(text),'phone',text);
});
test('a number split over messages is caught',()=>{
  assert.equal(findContact('912345',['07']),'phone');
  assert.equal(findContact('ثمانية',['07']),null);
  assert.equal(findContact('اثنين',['ثمانية','صفر سبعة']),'phone');
  assert.equal(findContact('4567',['هاد 123','079']),'phone');
  assert.equal(findContact('30',['بحب القراءة كتير وعمري 25']),null);
});
test('social media apps and usernames are caught',()=>{
  for(const text of ['سناب','ضيفني على السناب شات','سنابي sara','شو انستغرامك','الانستا تبعي','ع الفيس','فيسبوك','احكيني واتس','عالواتساب','تلجرام','تيك توك','اعطيني يوزرك',
    'سـنـاااب','س ن ا ب','my snap is sara','add me on Instagram','fb: sara','s n a p','@sara.99','sara_1994'])
    assert.equal(findContact(text),'social',text);
});
test('outside links are caught',()=>{
  for(const text of ['https://example.com','www.site.org/x','شوف instagram.com/me','t.me/abc','wa.me/962','name@gmail.com','mysite dot com','انستا دوت كوم','abc[.]net'])
    assert.equal(findContact(text),'link',text);
});
test('ordinary conversation is not blocked',()=>{
  for(const text of ['السلام عليكم','عمري 25 سنة وطولي 175','أنا واحد من تسعة إخوة','الساعة 07:30 بناسبني','من 2020 لهلأ','ok. me too','ست البيت','عندي ثلاثة اولاد','سعر الشقة 45000 دينار','I have one or two questions','نفسي اسافر','انا انسانة بحب الهدوء','the figure is big','snapshots of life','في سنابل بالحقل','انست بالحديث معك'])
    assert.equal(findContact(text),null,text);
});
