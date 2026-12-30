// Mock exam paper 2 (original questions, HSK 1 300-word closure only).
// Format: see tools/author-mock-exams.mjs. Speakers: Anna (female) / 李明 (male).
export default [
  // ---- Listening 1-5: hear a statement, judge the shown sentence ----
  ['ltf', 'Anna', '我昨天晚上在家看电视。', '她昨天晚上在家。', true, 'She was at home watching TV last night, so this is true.'],
  ['ltf', '李明', '我妹妹今年九岁，她是小学生。', '他妹妹十岁。', false, 'His younger sister is nine this year, not ten.'],
  ['ltf', 'Anna', '超市的面包很便宜，两个五块。', '两个面包五块。', true, 'Two bread rolls cost five yuan at the supermarket.'],
  ['ltf', '李明', '我坐飞机去上海，明天下午到。', '他坐火车去上海。', false, 'He is flying to Shanghai, not taking a train.'],
  ['ltf', 'Anna', '我不喜欢吃饺子，我喜欢吃面条儿。', '她喜欢吃面条儿。', true, 'She likes noodles, even though she does not like dumplings.'],
  // ---- Listening 6-10: hear a question, choose the reply ----
  ['lreply', 'Anna', '你女儿几岁？', ['她六岁。', '她是学生。', '她在学校。'], 0, '几岁 asks her age: she is six.'],
  ['lreply', '李明', '你中午想吃什么？', ['我想看书。', '我想吃包子。', '我想睡觉。'], 1, '吃什么 asks what she wants to eat: steamed buns.'],
  ['lreply', 'Anna', '你什么时候上班？', ['我坐车上班。', '我在公司上班。', '我上午八点上班。'], 2, '什么时候 asks when: he starts work at eight in the morning.'],
  ['lreply', '李明', '你认识她吗？', ['认识，她是我的同学。', '她很漂亮。', '她去商店。'], 0, '认识…吗 asks if she knows her: yes, she is her classmate.'],
  ['lreply', 'Anna', '今天星期几？', ['今天三号。', '今天星期三。', '现在上午。'], 1, '星期几 asks the day of the week: Wednesday.'],
  // ---- Listening 11-15: short dialogue, answer the question ----
  ['ldlg', [['李明', '你的电脑在哪里？'], ['Anna', '在我的房间里。']], 'Anna的电脑在哪里？', ['学校里', '公司里', '房间里'], 2, 'Her computer is in her room.'],
  ['ldlg', [['Anna', '李明，你明天怎么去公司？'], ['李明', '我坐出租车去。']], '李明明天怎么去公司？', ['坐出租车', '坐飞机', '坐火车'], 0, 'He will take a taxi to the company tomorrow.'],
  ['ldlg', [['李明', '这件衣服太大了，有小一点儿的吗？'], ['Anna', '有，这件小。']], '李明觉得这件衣服怎么样？', ['太小了', '太大了', '很便宜'], 1, 'He thinks this item of clothing is too big.'],
  ['ldlg', [['Anna', '你给谁打电话？'], ['李明', '我给我妈妈打电话。']], '李明给谁打电话？', ['他老师', '他朋友', '他妈妈'], 2, 'He is phoning his mother.'],
  ['ldlg', [['李明', '你会唱中文歌吗？'], ['Anna', '不会，我喜欢听歌。']], 'Anna会唱中文歌吗？', ['会', '不会', '很喜欢'], 1, 'Anna cannot sing Chinese songs; she likes listening to songs.'],
  // ---- Listening 16-20: hear a statement, answer the question ----
  ['lstmt', [['Anna', '我明年去英国学习汉语。']], 'Anna明年做什么？', ['去上海工作', '去英国学习汉语', '在家休息'], 1, 'Next year she is going to the UK to study Chinese.'],
  ['lstmt', [['李明', '我哥哥的儿子今年五岁，他很喜欢玩。']], '谁今年五岁？', ['李明', '李明的哥哥', '哥哥的儿子'], 2, 'His older brother’s son is five this year.'],
  ['lstmt', [['Anna', '这个杯子里的水太热了，我想喝一点儿牛奶。']], '什么太热了？', ['水', '牛奶', '茶'], 0, 'The water is too hot, so she wants some milk instead.'],
  ['lstmt', [['李明', '我今天上午有很多事，下午三点下班。']], '李明几点下班？', ['下午三点', '上午三点', '晚上三点'], 0, 'He finishes work at three in the afternoon.'],
  ['lstmt', [['Anna', '我的猫很小，它不喜欢玩，它喜欢睡觉。']], '猫喜欢做什么？', ['玩', '吃鸡蛋', '睡觉'], 2, 'The cat does not like playing; it likes sleeping.'],
  // ---- Reading 21-25: choose the word for the blank ----
  ['rfill', '请____，超市在哪里？', ['问', '吃', '睡'], 0, '请问 is used to ask politely where the supermarket is.'],
  ['rfill', '她____一件新衣服。', ['吃', '穿', '喝'], 1, '穿衣服 = to wear clothes.'],
  ['rfill', '我去书店买____。', ['水', '饭', '书'], 2, 'At a bookshop you buy books: 书.'],
  ['rfill', '晚上了，我想____家。', ['去', '来', '回'], 2, '回家 = to go back home.'],
  ['rfill', '我____唱歌，也喜欢听歌。', ['会', '很', '太'], 0, '会唱歌 = can sing.'],
  // ---- Reading 26-30: question and answer matching ----
  ['rqa', '你什么时候回家？', ['我晚上七点回家。', '我坐车回家。', '我家很大。'], 0, '什么时候 asks when: seven in the evening.'],
  ['rqa', '这个包子多少钱？', ['三个。', '三块。', '三点。'], 1, '多少钱 asks the price: three yuan.'],
  ['rqa', '你想去哪里玩？', ['我想明天玩。', '我想和朋友玩。', '我想去上海玩。'], 2, '去哪里 asks the place: Shanghai.'],
  ['rqa', '谁在房间里睡觉？', ['房间很大。', '我弟弟在房间里睡觉。', '我去房间。'], 1, '谁 asks who: his younger brother is sleeping in the room.'],
  ['rqa', '你可以给我水吗？', ['我明天上班。', '水很热。', '可以，给你。'], 2, '可以…吗 asks for something politely: “Yes, here you are.”'],
  // ---- Reading 31-35: read, then judge the statement ----
  ['rtf', 'Anna的姐姐在中学工作，她是老师。', '她在小学工作。', false, 'Her older sister works at a middle school, not a primary school.'],
  ['rtf', '我昨天买了十个鸡蛋，鸡蛋很便宜。', '鸡蛋很便宜。', true, 'The text says the eggs were cheap.'],
  ['rtf', '李明不喜欢看电视，他喜欢读书。', '李明喜欢看电视。', false, 'Li Ming does not like watching TV; he likes reading.'],
  ['rtf', '今年我二十岁，明年我二十一岁。', '明年他二十一岁。', true, 'He is twenty this year, so he will be twenty-one next year.'],
  ['rtf', '这家超市没有面包，有包子。', '这家超市有面包。', false, 'This supermarket has steamed buns, but no bread.'],
  // ---- Reading 36-40: short text comprehension ----
  ['rcomp', 'Anna现在住在上海，她在大学学习中文。', 'Anna现在住在哪里？', ['上海', '英国', '学校'], 0, 'Anna lives in Shanghai now and studies Chinese at university.'],
  ['rcomp', '李明的爸爸在医院工作，妈妈在学校工作。', '谁在学校工作？', ['李明的爸爸', '李明的妈妈', '李明'], 1, 'His mother works at a school; his father works at a hospital.'],
  ['rcomp', '我早上六点起床，七点吃早饭，八点上班。', '他几点吃早饭？', ['六点', '八点', '七点'], 2, 'He gets up at six, eats breakfast at seven, and works at eight.'],
  ['rcomp', '这个手机一千块，那个手机八百块。那个手机很便宜。', '哪个手机便宜？', ['那个', '这个', '都很贵'], 0, 'That phone costs eight hundred yuan, so it is the cheap one.'],
  ['rcomp', 'Anna今天上午去超市买菜，下午在家做饭。晚上她请朋友吃饭。', 'Anna下午做什么？', ['去超市买菜', '在家做饭', '在学校上课'], 1, 'In the afternoon she cooks at home.'],
];
