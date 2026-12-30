// Mock exam paper 1 (original questions, HSK 1 300-word closure only).
// Format: see tools/author-mock-exams.mjs. Speakers: Anna (female) / 李明 (male).
export default [
  // ---- Listening 1-5: hear a statement, judge the shown sentence ----
  ['ltf', 'Anna', '我明天上午去学校上课。', '她明天上午去学校。', true, 'She goes to school tomorrow morning, so the statement is true.'],
  ['ltf', '李明', '这本书五十块，那本书一百块。', '这本书一百块。', false, 'This book is fifty yuan; the other one is one hundred.'],
  ['ltf', 'Anna', '我家有三口人，爸爸、妈妈和我。', '她家有四口人。', false, 'Her family has three people, not four.'],
  ['ltf', '李明', '今天下雨，天气很冷。', '今天没有雨。', false, 'It is raining today, so “no rain” is wrong.'],
  ['ltf', 'Anna', '我喜欢喝茶，不喜欢喝牛奶。', '她喜欢喝茶。', true, 'She likes tea (but not milk), so this is true.'],
  // ---- Listening 6-10: hear a question, choose the reply ----
  ['lreply', '李明', '你叫什么名字？', ['我很好。', '我叫Anna。', '我去学校。'], 1, 'The question asks her name: “I am Anna.”'],
  ['lreply', 'Anna', '这件衣服多少钱？', ['一百五十块。', '现在三点。', '我买两个。'], 0, '多少钱 asks the price: 150 yuan.'],
  ['lreply', '李明', '你明天几点起床？', ['我七点睡觉。', '我明天去学校。', '我七点起床。'], 2, '几点起床 asks the time she gets up: seven.'],
  ['lreply', 'Anna', '你住在哪里？', ['我去那里。', '我住在这里。', '我在这里看书。'], 1, '住在哪里 asks where he lives: “I live here.”'],
  ['lreply', '李明', '你会开车吗？', ['车很大。', '我买车了。', '会，我会开车。'], 2, '会…吗 asks about ability: “Yes, I can drive.”'],
  // ---- Listening 11-15: short dialogue, answer the question ----
  ['ldlg', [['李明', 'Anna，你去哪里？'], ['Anna', '我去商店买水果。']], 'Anna去哪里？', ['学校', '商店', '医院'], 1, 'Anna is going to a shop to buy fruit.'],
  ['ldlg', [['Anna', '李明，你今天忙吗？'], ['李明', '不忙，我今天休息。']], '李明今天怎么样？', ['很忙', '生病了', '不忙'], 2, 'Li Ming is not busy; he is resting today.'],
  ['ldlg', [['李明', '你想喝什么？'], ['Anna', '我想喝茶。']], 'Anna想喝什么？', ['茶', '水', '牛奶'], 0, 'Anna wants to drink tea.'],
  ['ldlg', [['Anna', '这是你的手机吗？'], ['李明', '不是，我的手机在桌子上。']], '李明的手机在哪里？', ['椅子上', '桌子上', '房间里'], 1, 'His phone is on the table.'],
  ['ldlg', [['李明', '你哥哥是老师吗？'], ['Anna', '不是，他是医生。']], 'Anna的哥哥做什么工作？', ['老师', '学生', '医生'], 2, 'Her older brother is a doctor, not a teacher.'],
  // ---- Listening 16-20: hear a statement, answer the question ----
  ['lstmt', [['Anna', '我昨天去看电影了，电影很好看。']], 'Anna昨天做什么了？', ['看书', '看电影', '听歌'], 1, 'Yesterday she went to see a film.'],
  ['lstmt', [['李明', '我家的小狗很小，它喜欢玩。']], '小狗怎么样？', ['很大', '很忙', '很小'], 2, 'The puppy is very small.'],
  ['lstmt', [['Anna', '明天是星期五，我上午有课，下午休息。']], 'Anna明天什么时候休息？', ['下午', '上午', '中午'], 0, 'She has class in the morning and rests in the afternoon.'],
  ['lstmt', [['李明', '我买了两个苹果，一些鸡蛋。']], '他买了什么？', ['面包和牛奶', '苹果和鸡蛋', '饺子和茶'], 1, 'He bought two apples and some eggs.'],
  ['lstmt', [['Anna', '我正在学习中文，我的老师很好。']], '她正在做什么？', ['工作', '睡觉', '学习中文'], 2, 'She is studying Chinese right now.'],
  // ---- Reading 21-25: choose the word for the blank ----
  ['rfill', '我____喝茶。', ['学校', '喜欢', '明天'], 1, '喜欢喝茶 = likes drinking tea.'],
  ['rfill', '他是我的____，我们都学习中文。', ['朋友', '桌子', '天气'], 0, '朋友 = friend; “we both study Chinese”.'],
  ['rfill', '今天很____，我想喝水。', ['冷', '忙', '热'], 2, 'Hot weather makes you want water: 热.'],
  ['rfill', '她____去医院看病。', ['桌子', '明天', '漂亮'], 1, '明天去医院 = goes to hospital tomorrow.'],
  ['rfill', '这本书____？', ['几点', '几岁', '多少钱'], 2, '多少钱 asks the price of the book.'],
  // ---- Reading 26-30: question and answer matching ----
  ['rqa', '你家有几口人？', ['我很好。', '三口人。', '星期三。'], 1, '几口人 asks how many people are in the family.'],
  ['rqa', '现在几点？', ['现在上午九点。', '今天星期一。', '我九岁。'], 0, '几点 asks the time: nine in the morning.'],
  ['rqa', '你喜欢什么水果？', ['我喜欢看电影。', '我喜欢学校。', '我喜欢苹果。'], 2, '苹果 is the fruit among the options.'],
  ['rqa', '你去哪里买东西？', ['东西很贵。', '我去商店买东西。', '我买东西了。'], 1, '去哪里 asks the place: the shop.'],
  ['rqa', '谁是你的老师？', ['她是我的老师。', '我去学校。', '老师很忙。'], 0, '谁 asks who: “She is my teacher.”'],
  // ---- Reading 31-35: read, then judge the statement ----
  ['rtf', '我哥哥在大学学习，他是大学生。', '他是小学生。', false, 'He is a university student, not a primary-school pupil.'],
  ['rtf', 'Anna是英国人，她会说中文。', 'Anna会说中文。', true, 'The text says Anna can speak Chinese.'],
  ['rtf', '今天是星期六，学校没有课。', '今天学校有课。', false, 'On Saturday the school has no classes.'],
  ['rtf', '李明的女朋友是老师，她很漂亮。', '李明的女朋友是医生。', false, 'His girlfriend is a teacher, not a doctor.'],
  ['rtf', '我买了一件新衣服，五十块，不贵。', '这件衣服很贵。', false, 'Fifty yuan and “不贵” means it is not expensive.'],
  // ---- Reading 36-40: short text comprehension ----
  ['rcomp', '我叫李明，我是老师。我在学校工作。', '李明在哪里工作？', ['医院', '商店', '学校'], 2, 'Li Ming works at a school.'],
  ['rcomp', 'Anna今天生病了。她去医院看医生。', 'Anna去哪里了？', ['医院', '学校', '饭店'], 0, 'She went to the hospital to see a doctor.'],
  ['rcomp', '明天上午九点，我们坐火车去上海。', '他们几点去上海？', ['八点', '九点', '十点'], 1, 'They leave at nine tomorrow morning.'],
  ['rcomp', '这家饭店的菜很好吃，也不贵。', '这家饭店怎么样？', ['菜很贵', '没有菜', '菜很好吃'], 2, 'The food is tasty and not expensive.'],
  ['rcomp', '我有两只猫，一只大，一只小。它们都喜欢玩。', '他有几只猫？', ['一只', '三只', '两只'], 2, 'He has two cats, one big and one small.'],
];
