// Mock exam paper 3 (original questions, HSK 1 300-word closure only).
// Format: see tools/author-mock-exams.mjs. Speakers: Anna (female) / 李明 (male).
export default [
  // ---- Listening 1-5: hear a statement, judge the shown sentence ----
  ['ltf', 'Anna', '我妹妹今年八岁，她是小学生。', '她妹妹今年八岁。', true, 'Her younger sister is eight this year, so this is true.'],
  ['ltf', '李明', '我昨天晚上十点半睡觉了。', '他昨天晚上九点睡觉。', false, 'He went to sleep at half past ten, not nine.'],
  ['ltf', 'Anna', '今天有雪，外边很冷。', '今天外边很冷。', true, 'There is snow today and it is cold outside, so this is true.'],
  ['ltf', '李明', '我家有三只狗，没有猫。', '他家没有猫。', true, 'His home has three dogs and no cat, so this is true.'],
  ['ltf', 'Anna', '我不会唱歌，我喜欢听歌。', '她会唱歌。', false, 'She cannot sing; she likes listening to songs.'],
  // ---- Listening 6-10: hear a question, choose the reply ----
  ['lreply', '李明', '你今年几岁？', ['今天二十号。', '我今年二十岁。', '我有二十块钱。'], 1, '几岁 asks age: “I am twenty this year.”'],
  ['lreply', 'Anna', '书店在哪里？', ['书店在那边。', '书店有十本书。', '我昨天去书店了。'], 0, '在哪里 asks the place: “The bookshop is over there.”'],
  ['lreply', '李明', '你想吃什么？', ['我想喝牛奶。', '我吃包子了。', '我想吃包子。'], 2, '想吃什么 asks what she wants to eat: steamed buns.'],
  ['lreply', 'Anna', '喂，你好，李明在吗？', ['他是李明。', '他很好。', '他不在，他去上班了。'], 2, 'On the phone she asks if Li Ming is there: he is out at work.'],
  ['lreply', '李明', '这是你的杯子吗？', ['杯子很小。', '不是，我的杯子在椅子上。', '这是杯子。'], 1, 'Her cup is on the chair, so this one is not hers.'],
  // ---- Listening 11-15: short dialogue, answer the question ----
  ['ldlg', [['Anna', '你怎么去中国？'], ['李明', '我坐飞机去中国。']], '李明怎么去中国？', ['坐飞机', '坐火车', '坐出租车'], 0, 'Li Ming goes to China by plane.'],
  ['ldlg', [['李明', '牛奶多少钱？'], ['Anna', '牛奶十块，鸡蛋五块。']], '鸡蛋多少钱？', ['十五块', '十块', '五块'], 2, 'Milk is ten yuan and eggs are five yuan.'],
  ['ldlg', [['Anna', '她是谁？'], ['李明', '她是我的女朋友，她是大学生。']], '李明的女朋友是学生吗？', ['不是，她是老师。', '是，她是大学生。', '不是，她是医生。'], 1, 'His girlfriend is a university student.'],
  ['ldlg', [['李明', 'Anna，你认识那个人吗？'], ['Anna', '认识，他是我的同学。']], '那个人是谁？', ['Anna的同学', 'Anna的老师', 'Anna的哥哥'], 0, 'That person is Anna’s classmate.'],
  ['ldlg', [['Anna', '请问，先生，超市在哪里？'], ['李明', '超市在学校那边。']], 'Anna问什么？', ['超市多少钱？', '超市在哪里？', '谁在超市？'], 1, 'Anna asks where the supermarket is.'],
  // ---- Listening 16-20: hear a statement, answer the question ----
  ['lstmt', [['Anna', '我弟弟是中学生，他喜欢听歌。']], '她弟弟是小学生吗？', ['是。', '不是，他在大学学习。', '不是，他是中学生。'], 2, 'Her younger brother is a middle-school student.'],
  ['lstmt', [['李明', '我昨天晚上给妈妈打电话了。']], '他昨天晚上做什么了？', ['给妈妈打电话', '看电视', '听歌'], 0, 'Last night he phoned his mother.'],
  ['lstmt', [['Anna', '我喜欢吃饺子，也喜欢吃包子。']], '她喜欢吃什么？', ['米饭和面条儿', '饺子和包子', '面包和鸡蛋'], 1, 'She likes dumplings and steamed buns.'],
  ['lstmt', [['李明', '我早上七点吃早饭，晚上六点吃晚饭。']], '他几点吃晚饭？', ['早上七点', '中午十二点', '晚上六点'], 2, 'He eats dinner at six in the evening.'],
  ['lstmt', [['Anna', '我正在写汉字，汉字很好看。']], 'Anna正在做什么？', ['写汉字', '读书', '唱歌'], 0, 'She is writing Chinese characters right now.'],
  // ---- Reading 21-25: choose the word for the blank ----
  ['rfill', '我有三____书。', ['只', '本', '件'], 1, '本 is the measure word for books: 三本书.'],
  ['rfill', '他是中学生，他在____学习。', ['医院', '饭店', '中学'], 2, 'A middle-school student studies at a middle school: 中学.'],
  ['rfill', '杯子里有____。', ['牛奶', '椅子', '书'], 0, 'Milk can be in a cup: 牛奶.'],
  ['rfill', '今天星期六，明天是星期____。', ['五', '天', '一'], 1, 'The day after Saturday is Sunday: 星期天.'],
  ['rfill', '她不会唱____。', ['茶', '书', '歌'], 2, '唱歌 = to sing a song, so the blank is 歌.'],
  // ---- Reading 26-30: question and answer matching ----
  ['rqa', '你会唱歌吗？', ['会，我唱歌很好听。', '我喜欢听歌。', '我唱歌了。'], 0, '会…吗 asks about ability: “Yes, I sing well.”'],
  ['rqa', '你几点睡觉？', ['我十一点起床。', '我晚上十一点睡觉。', '我睡觉了。'], 1, '几点睡觉 asks the time he sleeps: eleven at night.'],
  ['rqa', '这是谁的杯子？', ['杯子在椅子上。', '这是杯子。', '这是Anna的杯子。'], 2, '谁的 asks whose: “This is Anna’s cup.”'],
  ['rqa', '你想吃饺子吗？', ['想，我想吃饺子。', '我吃饺子了。', '饺子十块。'], 0, '想…吗 asks if he wants dumplings: “Yes, I do.”'],
  ['rqa', '你家有猫吗？', ['猫很小。', '没有，我家有狗。', '我喜欢猫。'], 1, '有猫吗 asks if there is a cat: no, there is a dog.'],
  // ---- Reading 31-35: read, then judge the statement ----
  ['rtf', 'Anna的男朋友开出租车，他早上上班，晚上回家。', '他会开车。', true, 'He drives a taxi, so he can drive.'],
  ['rtf', '今天是星期天，Anna上午听歌，下午去超市买牛奶。', 'Anna上午去超市。', false, 'She listens to songs in the morning and goes to the supermarket in the afternoon.'],
  ['rtf', '一个包子两块，我买了三个。', '一个包子两块。', true, 'One steamed bun is two yuan, so this is true.'],
  ['rtf', '杯子在椅子上，书在桌子上。', '书在椅子上。', false, 'The cup is on the chair; the book is on the table.'],
  ['rtf', 'Anna和李明是同学，他们都学习汉语。', '他们是同学。', true, 'The text says Anna and Li Ming are classmates.'],
  // ---- Reading 36-40: short text comprehension ----
  ['rcomp', '今天晚上我和朋友去饭店吃饭。我们吃了饺子和米饭，喝了茶。', '他们喝了什么？', ['牛奶', '水', '茶'], 2, 'At the restaurant they drank tea.'],
  ['rcomp', 'Anna明天上午十点坐飞机去中国，下午三点到中国。', 'Anna几点到中国？', ['下午三点', '上午十点', '晚上十点'], 0, 'She leaves at ten and arrives at three in the afternoon.'],
  ['rcomp', '我儿子今年六岁，女儿今年三岁。他们都喜欢玩。', '女儿今年几岁？', ['六岁', '九岁', '三岁'], 2, 'The son is six and the daughter is three.'],
  ['rcomp', 'Anna去超市买了牛奶、鸡蛋和苹果。', 'Anna买了什么？', ['面包、包子和饺子', '牛奶、鸡蛋和苹果', '茶、水和牛奶'], 1, 'She bought milk, eggs and apples at the supermarket.'],
  ['rcomp', '李明是中学生，Anna是大学生。Anna在大学学习中文，李明在中学学习汉语。', 'Anna在哪里学习？', ['大学', '中学', '小学'], 0, 'Anna is a university student and studies at a university.'],
];
