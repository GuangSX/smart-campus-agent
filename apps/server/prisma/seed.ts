import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { allToolNames } from '../src/tools';
import { embed, vectorToJson } from '../src/rag';
import { syncVectorsFromDb } from '../src/vector';

const prisma = new PrismaClient();

async function main() {
  const [adminHash, teacherHash, studentHash] = await Promise.all([
    bcrypt.hash('admin123', 10),
    bcrypt.hash('teacher123', 10),
    bcrypt.hash('student123', 10),
  ]);

  const users = [
    {
      username: 'admin',
      passwordHash: adminHash,
      name: '张明',
      role: 'admin',
      college: '信息中心',
      className: '',
    },
    {
      username: 'teacher',
      passwordHash: teacherHash,
      name: '李静',
      role: 'teacher',
      college: '计算机学院',
      className: '',
      teacherNo: 'T2018012',
    },
    {
      username: 'teacher2',
      passwordHash: teacherHash,
      name: '王强',
      role: 'teacher',
      college: '数学与统计学院',
      className: '',
      teacherNo: 'T2016008',
    },
    {
      username: 'teacher3',
      passwordHash: teacherHash,
      name: '陈静',
      role: 'teacher',
      college: '外国语学院',
      className: '',
      teacherNo: 'T2019021',
    },
    {
      username: 'teacher4',
      passwordHash: teacherHash,
      name: '赵磊',
      role: 'teacher',
      college: '体育学院',
      className: '',
      teacherNo: 'T2020045',
    },
    {
      username: 'teacher5',
      passwordHash: teacherHash,
      name: '周敏',
      role: 'teacher',
      college: '艺术设计学院',
      className: '',
      teacherNo: 'T2021033',
    },
    {
      username: 'student',
      passwordHash: studentHash,
      name: '王小明',
      role: 'student',
      college: '计算机学院',
      className: '软件工程2301班',
      studentNo: '2023010101',
    },
    {
      username: 'student2',
      passwordHash: studentHash,
      name: '陈小雨',
      role: 'student',
      college: '计算机学院',
      className: '软件工程2301班',
      studentNo: '2023010102',
    },
    {
      username: 'student3',
      passwordHash: studentHash,
      name: '刘洋',
      role: 'student',
      college: '计算机学院',
      className: '软件工程2301班',
      studentNo: '2023010103',
    },
    {
      username: 'student4',
      passwordHash: studentHash,
      name: '赵一鸣',
      role: 'student',
      college: '计算机学院',
      className: '软件工程2301班',
      studentNo: '2023010104',
    },
  ];

  const userMap = new Map<string, string>();
  for (const user of users) {
    const saved = await prisma.user.upsert({
      where: { username: user.username },
      create: user,
      update: {},
    });
    userMap.set(user.username, saved.id);
  }

  const semester = '2026-2027学年第一学期';
  const courses = [
    { code: 'SE101', name: '软件工程导论', teacher: 'teacher', weekday: 1, startPeriod: 1, endPeriod: 2, location: 'A301', credits: 3 },
    { code: 'DB201', name: '数据库原理', teacher: 'teacher', weekday: 3, startPeriod: 3, endPeriod: 4, location: 'B204', credits: 4 },
    { code: 'DS202', name: '数据结构', teacher: 'teacher', weekday: 5, startPeriod: 5, endPeriod: 6, location: 'A405', credits: 4 },
    { code: 'MA101', name: '高等数学', teacher: 'teacher2', weekday: 2, startPeriod: 1, endPeriod: 2, location: 'C102', credits: 4 },
    { code: 'EN101', name: '大学英语', teacher: 'teacher3', weekday: 4, startPeriod: 3, endPeriod: 4, location: 'D205', credits: 3 },
    { code: 'PE101', name: '体育', teacher: 'teacher4', weekday: 3, startPeriod: 7, endPeriod: 8, location: '风雨操场', credits: 1 },
    { code: 'OS301', name: '操作系统', teacher: 'teacher', weekday: 3, startPeriod: 5, endPeriod: 6, location: 'A302', credits: 4 },
    { code: 'CN301', name: '计算机网络', teacher: 'teacher', weekday: 5, startPeriod: 1, endPeriod: 2, location: 'B301', credits: 3 },
    { code: 'PH201', name: '大学物理', teacher: 'teacher2', weekday: 1, startPeriod: 3, endPeriod: 4, location: 'C201', credits: 3 },
    { code: 'AR101', name: '设计思维与创新', teacher: 'teacher5', weekday: 4, startPeriod: 7, endPeriod: 8, location: '艺术楼A101', credits: 2 },
  ];

  const courseMap = new Map<string, string>();
  for (const course of courses) {
    const saved = await prisma.course.upsert({
      where: { code: course.code },
      create: {
        code: course.code,
        name: course.name,
        teacherId: userMap.get(course.teacher)!,
        className: '软件工程2301班',
        semester,
        weekday: course.weekday,
        startPeriod: course.startPeriod,
        endPeriod: course.endPeriod,
        location: course.location,
        credits: course.credits,
      },
      update: {},
    });
    courseMap.set(course.code, saved.id);
  }

  const students = ['student', 'student2', 'student3', 'student4'];
  for (const username of students) {
    for (const course of courses) {
      await prisma.enrollment.upsert({
        where: {
          courseId_studentId: {
            courseId: courseMap.get(course.code)!,
            studentId: userMap.get(username)!,
          },
        },
        create: {
          courseId: courseMap.get(course.code)!,
          studentId: userMap.get(username)!,
        },
        update: {},
      });
    }
  }

  const term = '2026-2027-1';
  const gradeBook: Record<string, number[]> = {
    student: [88, 92, 90, 76, 85, 95, 84, 89, 78, 86],
    student2: [91, 89, 87, 82, 90, 93, 88, 86, 84, 92],
    student3: [75, 68, 72, 80, 78, 88, 74, 70, 66, 81],
    student4: [83, 85, 79, 88, 86, 90, 82, 84, 80, 87],
  };

  for (const [username, scores] of Object.entries(gradeBook)) {
    for (let index = 0; index < courses.length; index += 1) {
      const code = courses[index].code;
      await prisma.grade.upsert({
        where: {
          courseId_studentId_term: {
            courseId: courseMap.get(code)!,
            studentId: userMap.get(username)!,
            term,
          },
        },
        create: {
          courseId: courseMap.get(code)!,
          studentId: userMap.get(username)!,
          term,
          score: scores[index],
        },
        update: {},
      });
    }
  }

  // 历史学期成绩：用于学业预警演示（含不及格记录），按 term 幂等写入
  const previousTerm = '2025-2026-2';
  const historyBook: Record<string, Record<string, number>> = {
    student: { PH201: 57 },
    student3: { MA101: 52, DS202: 48, DB201: 55, EN101: 64 },
    student2: { PE101: 58 },
  };

  for (const [username, scores] of Object.entries(historyBook)) {
    for (const [code, score] of Object.entries(scores)) {
      await prisma.grade.upsert({
        where: {
          courseId_studentId_term: {
            courseId: courseMap.get(code)!,
            studentId: userMap.get(username)!,
            term: previousTerm,
          },
        },
        create: {
          courseId: courseMap.get(code)!,
          studentId: userMap.get(username)!,
          term: previousTerm,
          score,
        },
        update: { score },
      });
    }
  }

  const knowledgeDocs = [
    {
      title: '学生请假管理规定',
      category: '学籍管理',
      content:
        '学生因病因事不能参加教学活动，应提前在智慧校园提交请假申请。病假须上传校医院或二级甲等以上医院证明；事假原则上每学期累计不超过 7 天。请假 3 天以内由任课教师审批，3 天以上须经辅导员审核、学院分管领导审批。未获批准擅自缺课按旷课处理，旷课累计达到课程学时三分之一者不得参加期末考试。紧急情况可先电话告知辅导员，事后 24 小时内补办手续。',
    },
    {
      title: '奖学金评定办法',
      category: '奖励资助',
      content:
        '国家奖学金标准为每生每年 8000 元，要求上一学年加权平均分不低于 85 分、单科无不及格且综合测评排名前 10%。校级一等奖学金 3000 元，要求加权平均分不低于 82 分。评审工作每年 9 月启动，经个人申请、班级评议、学院评审、学校公示 5 个工作日无异议后发放。获得奖学金的学生须参加不少于 20 小时的志愿服务。',
    },
    {
      title: '图书馆借阅规则',
      category: '图书服务',
      content:
        '本科生可同时借阅 10 册图书，借期 30 天，可续借 1 次、延长 15 天。逾期归还按每册每天 0.1 元收取滞纳金，单册上限 20 元。考试周前一周起停止续借。工具书、期刊和特藏文献仅限馆内阅览。遗失图书须购买同版本新书赔偿，无法购买时按书价 3 倍赔偿。',
    },
    {
      title: '学生宿舍管理规定',
      category: '宿舍管理',
      content:
        '学生宿舍门禁时间为 23:30，晚归须在宿管处登记并说明原因。严禁使用 800W 以上大功率电器、明火器具和私拉电线。访客须在门卫登记，22:00 前离开。调整宿舍须经学院审批并由宿管中心统一安排，不得私自调换或转让床位。宿舍卫生每周检查一次，连续三次不合格将通报批评。',
    },
    {
      title: '校园卡补办流程',
      category: '办事指南',
      content:
        '校园卡遗失后应立即在智慧校园“校园卡服务”中挂失，防止余额被盗刷。挂失后携带本人身份证或学生证到大学生服务中心 3 号窗口办理补卡，工本费 20 元，现场制卡立等可取。原卡余额将在 3 个工作日内转入新卡。找到原卡后可办理解挂，但已补办的新卡不能退费。',
    },
    {
      title: '教室借用流程',
      category: '办事指南',
      content:
        '借用公共教室须提前 2 个工作日通过智慧校园提交申请，注明用途、使用人数、时间及设备需求，经指导教师和教务处审批后生效。不得用于商业活动或校外培训。使用期间须爱护设备，活动结束后恢复桌椅、关闭电源和门窗。无故爽约 2 次将暂停一学期借用资格。',
    },
    {
      title: '考试违规处理办法',
      category: '教学管理',
      content:
        '考生须持学生证和身份证提前 15 分钟入场。携带手机、智能手表等电子设备进入考场，无论是否使用，均按考试违纪处理，该科成绩记零分。抄袭、传递答案、替考、组织作弊等行为认定为考试作弊，给予记过以上处分并记入个人档案。处分决定作出前，学生有权陈述和申辩。',
    },
    {
      title: '校园网与 VPN 使用指南',
      category: '信息服务',
      content:
        '校园网账号为本人学号或工号，初始密码为身份证号后六位，首次登录须修改密码。宿舍有线网络需在自助服务页面绑定电脑 MAC 地址。校园无线网络名称为 Campus-WiFi，使用统一身份认证登录。校外访问图书馆数据库须先连接 VPN，地址为 vpn.campus.edu.cn，账号密码与校园网一致。网络故障可拨打信息中心电话 8001 报修。',
    },
    {
      title: '宿舍维修申报指南',
      category: '宿舍管理',
      content:
        '宿舍设施损坏可在智慧校园“报修工单”提交，选择宿舍类别并填写楼栋房间号、故障现象和联系方式。水电类紧急故障（漏水、断电）可直接拨打宿管值班电话 8100，同时补交工单。维修人员一般 24 小时内响应，48 小时内完成；需要更换配件或厂家上门的，会在工单中说明预计时间。维修完成后请在工单中确认，连续三次无人确认的工单将自动关闭。',
    },
    {
      title: '学生心理咨询预约指南',
      category: '学生服务',
      content:
        '学校心理健康教育中心提供免费心理咨询，地点在大学生活动中心 305。可在智慧校园“心理服务”预约，也可拨打预约电话 8200。咨询时间为工作日 9:00-17:00，每次 50 分钟，每人每学期可预约 8 次。咨询内容严格保密，涉及自伤或伤人风险时按危机干预流程处理。紧急情况可 24 小时拨打心理援助热线 400-161-9995。',
    },
  ];

  for (const doc of knowledgeDocs) {
    const exists = await prisma.knowledge.findFirst({ where: { title: doc.title } });
    if (!exists) {
      let embedding: string | null = null;
      try {
        const vec = await embed(`${doc.title} ${doc.category} ${doc.content}`);
        embedding = vectorToJson(vec);
      } catch {
        embedding = null;
      }
      await prisma.knowledge.create({
        data: { ...doc, embedding, version: 1, enabled: true },
      });
    }
  }

  const notices = [
    { title: '关于开展 2026 年秋季学期期中教学检查的通知', category: '教学', content: '11 月 10 日至 11 月 21 日开展期中教学检查，请各学院组织听课、学生座谈并提交检查报告。', daysAgo: 1 },
    { title: '第十五届校园科技创新大赛报名启动', category: '活动', content: '大赛设软件、硬件、数据应用三个赛道，报名截止 11 月 20 日，决赛于 12 月 6 日举行。', daysAgo: 2 },
    { title: '图书馆临时闭馆通知', category: '图书', content: '因电力系统检修，图书馆于 11 月 15 日 8:00 至 14:00 临时闭馆，自习室正常开放。', daysAgo: 3 },
    { title: '冬季宿舍安全用电专项检查', category: '安全', content: '11 月 18 日起开展宿舍安全用电检查，重点排查大功率电器与私拉电线，请同学们提前自查。', daysAgo: 4 },
    { title: '关于 2026 年秋季学期期末考试安排的通知', category: '教学', content: '期末考试定于 2027 年 1 月 4 日至 1 月 15 日进行，具体场次将于 12 月 20 日前发布，请合理安排复习。', daysAgo: 5 },
    { title: '校园歌手大赛报名开启', category: '活动', content: '校园歌手大赛即日起接受报名，初赛 11 月 23 日、决赛 12 月 12 日举行，可在学生活动中心现场报名。', daysAgo: 6 },
    { title: '大学生医保集中缴费提醒', category: '服务', content: '2027 年度大学生医保集中缴费截止 12 月 10 日，请通过校园缴费平台完成，逾期将影响次年报销。', daysAgo: 7 },
    { title: '图书馆新增电子资源试用通知', category: '图书', content: '即日起开通 5 个外文数据库试用，试用期至 12 月 31 日，校内可直接访问，校外请先连接 VPN。', daysAgo: 8 },
    { title: '校园网络安全应急演练公告', category: '安全', content: '11 月 25 日 22:00 至 23:00 将进行网络安全应急演练，届时部分业务系统可能短暂不可用。', daysAgo: 9 },
    { title: '2027 届毕业生就业双选会预告', category: '就业', content: '2027 届毕业生秋季双选会定于 11 月 29 日在体育馆举行，已有 120 余家单位报名，请提前准备简历。', daysAgo: 10 },
  ];

  for (const notice of notices) {
    const exists = await prisma.notice.findFirst({ where: { title: notice.title } });
    if (!exists) {
      await prisma.notice.create({
        data: {
          title: notice.title,
          category: notice.category,
          content: notice.content,
          publishedAt: new Date(Date.now() - notice.daysAgo * 24 * 60 * 60 * 1000),
        },
      });
    }
  }

  const leaves = [
    { number: 'QJ20261020001', student: 'student', course: 'DS202', type: '公假', startDate: '2026-10-20', endDate: '2026-10-20', reason: '参加省级大学生程序设计竞赛', status: 'approved', reviewer: 'teacher', comment: '同意，注意自行补齐课程内容。' },
    { number: 'QJ20261112001', student: 'student2', course: 'DB201', type: '病假', startDate: '2026-11-12', endDate: '2026-11-12', reason: '发烧前往校医院就诊', status: 'pending', reviewer: null, comment: '' },
    { number: 'QJ20260901002', student: 'student', course: 'SE101', type: '事假', startDate: '2026-09-18', endDate: '2026-09-18', reason: '参加家庭重要事务', status: 'approved', reviewer: 'teacher', comment: '已核实，同意。' },
    { number: 'QJ20260915003', student: 'student2', course: 'MA101', type: '病假', startDate: '2026-09-22', endDate: '2026-09-23', reason: '急性肠胃炎，附医院证明', status: 'approved', reviewer: 'teacher2', comment: '注意休息，返校后补交作业。' },
    { number: 'QJ20260926004', student: 'student3', course: 'PE101', type: '事假', startDate: '2026-10-09', endDate: '2026-10-09', reason: '参加校外实习面试', status: 'rejected', reviewer: 'teacher4', comment: '体育课缺勤已达上限，不予批准。' },
    { number: 'QJ20261008005', student: 'student3', course: 'EN101', type: '公假', startDate: '2026-10-16', endDate: '2026-10-17', reason: '代表学院参加英语演讲比赛', status: 'approved', reviewer: 'teacher3', comment: '同意，比赛加油。' },
    { number: 'QJ20261021006', student: 'student4', course: 'OS301', type: '病假', startDate: '2026-10-28', endDate: '2026-10-30', reason: '住院观察，附住院证明', status: 'approved', reviewer: 'teacher', comment: '同意，返校后安排补课。' },
    { number: 'QJ20261103007', student: 'student4', course: 'CN301', type: '事假', startDate: '2026-11-06', endDate: '2026-11-06', reason: '办理护照', status: 'pending', reviewer: null, comment: '' },
    { number: 'QJ20261105008', student: 'student', course: 'AR101', type: '事假', startDate: '2026-11-13', endDate: '2026-11-13', reason: '参加设计工作坊', status: 'pending', reviewer: null, comment: '' },
    { number: 'QJ20261108009', student: 'student2', course: 'PH201', type: '病假', startDate: '2026-11-11', endDate: '2026-11-11', reason: '牙科手术复诊', status: 'pending', reviewer: null, comment: '' },
    { number: 'QJ20261108010', student: 'student3', course: 'SE101', type: '公假', startDate: '2026-11-14', endDate: '2026-11-14', reason: '参加校运动会志愿服务', status: 'approved', reviewer: 'teacher', comment: '同意。' },
  ];

  for (const leave of leaves) {
    await prisma.leaveRequest.upsert({
      where: { number: leave.number },
      create: {
        number: leave.number,
        studentId: userMap.get(leave.student)!,
        courseId: courseMap.get(leave.course)!,
        type: leave.type,
        startDate: leave.startDate,
        endDate: leave.endDate,
        reason: leave.reason,
        status: leave.status,
        reviewerId: leave.reviewer ? userMap.get(leave.reviewer)! : null,
        reviewComment: leave.comment,
      },
      update: {},
    });
  }

  const tickets = [
    { number: 'BX20261105001', reporter: 'student', location: 'A3-402 宿舍', category: '网络', description: '宿舍网口指示灯不亮，无法连接校园网。', status: 'processing', comment: '已派单至网络中心，预计 48 小时内上门。' },
    { number: 'BX20261106002', reporter: 'student2', location: '教学楼 B204', category: '水电', description: '教室空调漏水，地面湿滑。', status: 'pending', comment: '' },
    { number: 'BX20260908003', reporter: 'student3', location: 'A2-215 宿舍', category: '宿舍', description: '宿舍门锁损坏，无法正常反锁。', status: 'resolved', comment: '已更换锁芯。' },
    { number: 'BX20260919004', reporter: 'student', location: '图书馆 3 楼自习区', category: '水电', description: '多盏照明灯闪烁，影响自习。', status: 'resolved', comment: '已更换灯管并检修线路。' },
    { number: 'BX20261012005', reporter: 'student2', location: '实验楼 C305', category: '实验室', description: '实验台电源插座无电。', status: 'processing', comment: '电工已现场排查，等待配件。' },
    { number: 'BX20261020006', reporter: 'student4', location: 'A1-108 宿舍', category: '网络', description: '无线信号弱，频繁掉线。', status: 'processing', comment: '已加装 AP，观察中。' },
    { number: 'BX20261027007', reporter: 'student3', location: '体育场看台', category: '其他', description: '看台座椅损坏存在安全隐患。', status: 'pending', comment: '' },
    { number: 'BX20261101008', reporter: 'student4', location: '教学楼 D205', category: '教室', description: '投影仪无法开机。', status: 'resolved', comment: '已更换投影仪电源模块。' },
    { number: 'BX20261103009', reporter: 'student', location: 'A3 公共浴室', category: '水电', description: '热水忽冷忽热。', status: 'pending', comment: '' },
    { number: 'BX20261107010', reporter: 'student2', location: '大学生活动中心', category: '其他', description: '一楼自动售货机故障吞币。', status: 'processing', comment: '已联系运营商处理。' },
  ];

  for (const ticket of tickets) {
    await prisma.repairTicket.upsert({
      where: { number: ticket.number },
      create: {
        number: ticket.number,
        reporterId: userMap.get(ticket.reporter)!,
        location: ticket.location,
        category: ticket.category,
        description: ticket.description,
        status: ticket.status,
        handlerComment: ticket.comment,
      },
      update: {},
    });
  }

  const evalCases = [
    { input: '我明天有什么课', expectedTool: 'query_schedule', category: '课表' },
    { input: '帮我查一下这学期成绩', expectedTool: 'query_grades', category: '成绩' },
    { input: '我的绩点是多少', expectedTool: 'query_grades', category: '成绩' },
    { input: '请假需要提交什么材料', expectedTool: 'search_campus_knowledge', category: '知识库' },
    { input: '怎么申请国家奖学金', expectedTool: 'search_campus_knowledge', category: '知识库' },
    { input: '图书馆一次能借几本书', expectedTool: 'search_campus_knowledge', category: '知识库' },
    { input: '最近有什么通知公告', expectedTool: 'list_notices', category: '通知' },
    { input: '我的报修工单处理到哪一步了', expectedTool: 'list_repair_tickets', category: '报修' },
    { input: '校园卡丢失了怎么补办', expectedTool: 'search_campus_knowledge', category: '知识库' },
    { input: '宿舍可以使用大功率电器吗', expectedTool: 'search_campus_knowledge', category: '知识库' },
  ];

  for (const item of evalCases) {
    const exists = await prisma.evalCase.findFirst({ where: { input: item.input } });
    if (!exists) {
      await prisma.evalCase.create({ data: { ...item, enabled: true } });
    }
  }

  for (const name of allToolNames) {
    await prisma.toolPolicy.upsert({ where: { name }, create: { name, enabled: true }, update: {} });
  }

  const memories = [
    { userId: userMap.get('student')!, key: '称呼', value: '小明' },
    { userId: userMap.get('student')!, key: '常驻校区', value: '东校区' },
    { userId: userMap.get('student')!, key: '常用地点', value: '图书馆三楼' },
    { userId: userMap.get('student')!, key: '临时偏好', value: '本周想找自习室', expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    { userId: userMap.get('teacher')!, key: '称呼', value: '李老师' },
    { userId: userMap.get('teacher')!, key: '办公地点', value: '计算机学院 A 区 305' },
    { userId: userMap.get('student2')!, key: '称呼', value: '小雨' },
  ];

  for (const memory of memories) {
    await prisma.memory.upsert({
      where: { userId_key: { userId: memory.userId, key: memory.key } },
      create: {
        userId: memory.userId,
        key: memory.key,
        value: memory.value,
        ...(memory.expiresAt ? { expiresAt: memory.expiresAt } : {}),
      },
      update: {},
    });
  }

  // ---------- 校园卡 ----------
  const cardSeeds = [
    { username: 'student', balanceCents: 12850 },
    { username: 'student2', balanceCents: 8600 },
    { username: 'student3', balanceCents: 15000 },
    { username: 'student4', balanceCents: 5200 },
    { username: 'teacher', balanceCents: 20000 },
    { username: 'admin', balanceCents: 30000 },
  ];
  for (const item of cardSeeds) {
    const userId = userMap.get(item.username);
    if (!userId) continue;
    const card = await prisma.campusCard.upsert({
      where: { userId },
      create: { userId, balanceCents: item.balanceCents },
      update: {},
    });
    const txCount = await prisma.cardTransaction.count({ where: { cardId: card.id } });
    if (txCount === 0 && card.balanceCents > 0) {
      await prisma.cardTransaction.create({
        data: {
          cardId: card.id,
          amountCents: card.balanceCents,
          type: 'RECHARGE',
          memo: '开学初始余额',
          balanceAfter: card.balanceCents,
        },
      });
    }
  }

  // ---------- 洗衣房与设备 ----------
  const laundryRooms = [
    {
      name: '梅园 1 号洗衣房',
      building: '梅园1号楼',
      machines: [
        { code: 'W-01', type: 'washer', priceCents: 300 },
        { code: 'W-02', type: 'washer', priceCents: 300 },
        { code: 'D-01', type: 'dryer', priceCents: 200 },
      ],
    },
    {
      name: '竹园 2 号洗衣房',
      building: '竹园2号楼',
      machines: [
        { code: 'W-11', type: 'washer', priceCents: 350 },
        { code: 'W-12', type: 'washer', priceCents: 350 },
        { code: 'D-11', type: 'dryer', priceCents: 250 },
      ],
    },
    {
      name: '留学生公寓洗衣房',
      building: '留学生公寓B座',
      machines: [
        { code: 'W-21', type: 'washer', priceCents: 400 },
        { code: 'D-21', type: 'dryer', priceCents: 300 },
      ],
    },
  ];

  for (const roomSeed of laundryRooms) {
    const room =
      (await prisma.laundryRoom.findFirst({ where: { name: roomSeed.name } })) ??
      (await prisma.laundryRoom.create({
        data: { name: roomSeed.name, building: roomSeed.building },
      }));
    for (const machine of roomSeed.machines) {
      await prisma.laundryMachine.upsert({
        where: { code: machine.code },
        create: { ...machine, roomId: room.id },
        update: { roomId: room.id },
      });
    }
  }

  // ---------- 校内点餐：档口与菜品 ----------
  const foodMerchants = [
    {
      name: '一食堂 · 家常小炒',
      location: '第一食堂 1 楼东侧',
      openHour: 10,
      closeHour: 20,
      dishes: [
        { name: '番茄炒蛋盖饭', priceCents: 1200, category: '主食', tags: '下饭,经典' },
        { name: '青椒肉丝盖饭', priceCents: 1400, category: '主食', tags: '微辣,现炒' },
        { name: '红烧鸡腿饭', priceCents: 1600, category: '主食', tags: '招牌,大份' },
        { name: '紫菜蛋花汤', priceCents: 300, category: '汤品', tags: '清淡' },
        { name: '酸梅汤', priceCents: 400, category: '饮品', tags: '冰镇' },
      ],
    },
    {
      name: '二食堂 · 早餐铺',
      location: '第二食堂 1 楼正门',
      openHour: 6,
      closeHour: 10,
      dishes: [
        { name: '小笼包（6只）', priceCents: 800, category: '早餐', tags: '现蒸' },
        { name: '豆浆', priceCents: 250, category: '饮品', tags: '现磨,无糖可选' },
        { name: '茶叶蛋', priceCents: 200, category: '小吃', tags: '入味' },
        { name: '鲜肉包', priceCents: 350, category: '早餐', tags: '热销' },
        { name: '小米粥', priceCents: 300, category: '早餐', tags: '养胃' },
      ],
    },
    {
      name: '三食堂 · 轻食奶茶',
      location: '第三食堂 2 楼',
      openHour: 9,
      closeHour: 21,
      dishes: [
        { name: '鸡胸肉沙拉', priceCents: 1800, category: '主食', tags: '低脂,高蛋白' },
        { name: '珍珠奶茶（大杯）', priceCents: 1200, category: '饮品', tags: '人气,少冰' },
        { name: '冰美式', priceCents: 1000, category: '饮品', tags: '提神' },
        { name: '芝士厚蛋烧', priceCents: 900, category: '小吃', tags: '现做' },
        { name: '酸奶杯', priceCents: 700, category: '小吃', tags: '清爽' },
      ],
    },
  ];

  let foodDishCount = 0;
  for (const merchantSeed of foodMerchants) {
    const { dishes, ...merchantData } = merchantSeed;
    const merchant =
      (await prisma.foodMerchant.findFirst({ where: { name: merchantData.name } })) ??
      (await prisma.foodMerchant.create({ data: merchantData }));
    for (const dish of dishes) {
      const exists = await prisma.foodDish.findFirst({
        where: { merchantId: merchant.id, name: dish.name },
      });
      if (!exists) {
        await prisma.foodDish.create({ data: { ...dish, merchantId: merchant.id } });
        foodDishCount += 1;
      }
    }
  }

  const vectorSync = await syncVectorsFromDb().catch((error) => ({
    store: 'local' as const,
    synced: 0,
    skipped: 0,
    error: error instanceof Error ? error.message : '向量同步失败',
  }));

  console.log(
    `[seed] 种子数据已写入：${users.length} 个账号、${courses.length} 门课程、${Object.keys(gradeBook).length * courses.length} 条成绩、` +
      `${knowledgeDocs.length} 篇知识、${notices.length} 条通知、${leaves.length} 条请假、${tickets.length} 条报修、${evalCases.length} 条评测用例、` +
      `${foodMerchants.length} 个点餐档口（新增 ${foodDishCount} 道菜）`,
  );
  console.log(
    `[seed] 向量同步：${vectorSync.store} 写入 ${vectorSync.synced} 条，跳过 ${vectorSync.skipped} 条${vectorSync.error ? `，错误：${vectorSync.error}` : ''}`,
  );
}

main()
  .catch((error) => {
    console.error('[seed] 失败', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
