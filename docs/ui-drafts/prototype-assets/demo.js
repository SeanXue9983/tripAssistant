// 静态稿共用的演示数据与渲染。
// 只为一个目的服务：让同一份线路同时出现在左侧列表和右侧地图上。
// 不连接后端；正式实现时这些内容会由 Vue 组件和真实数据替换。
(function () {
  'use strict';

  const W = 1200;
  const H = 820;

  const KIND_LABEL = { sight: '景点', meal: '美食', lodging: '住宿', shopping: '购物', transport: '交通' };

  const ICONS = {
    spark:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M12 3l1.7 4.6 4.6 1.7-4.6 1.7L12 15.6l-1.7-4.6L5.7 9.3l4.6-1.7z" fill="currentColor"/><path d="M18.6 14.6l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z" fill="currentColor"/></svg>',
    bell:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 20.5a2 2 0 004 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    gear:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.2" stroke="currentColor" stroke-width="3.4" stroke-dasharray="3.2 3.24"/><circle cx="12" cy="12" r="5.4" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/></svg>',
    back:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M14.5 5.5L8 12l6.5 6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    wallet:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="13" rx="2.5" stroke="currentColor" stroke-width="1.6"/><path d="M3 10h18" stroke="currentColor" stroke-width="1.6"/><circle cx="16.5" cy="14.5" r="1.2" fill="currentColor"/></svg>',
    pause:
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M8.5 5.5v13M15.5 5.5v13" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    sun:
      '<svg class="wxi" width="26" height="26" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="4.4" fill="#ffd66b"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" stroke="#f5b93a" stroke-width="1.6" stroke-linecap="round"/></svg>',
    cloudy:
      '<svg class="wxi" width="26" height="26" viewBox="0 0 24 24" fill="none"><circle cx="9" cy="9" r="3.8" fill="#ffd66b"/><path d="M8 18.5a3.7 3.7 0 01-.5-7.37A5.1 5.1 0 0117.4 12.6 3.2 3.2 0 0116.9 18.5z" fill="#fff" stroke="#9db1cf" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    rain:
      '<svg class="wxi" width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M8 15.5a3.7 3.7 0 01-.5-7.37A5.1 5.1 0 0117.4 9.6 3.2 3.2 0 0116.9 15.5z" fill="#e3ecf8" stroke="#8fa6c9" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.6 17.8l-1 2.6M12 17.8l-1 2.6M15.4 17.8l-1 2.6" stroke="#4a8fe0" stroke-width="1.6" stroke-linecap="round"/></svg>',
    warm:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M10 4.5a2.5 2.5 0 015 0v8.6a5 5 0 11-5 0z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 10v5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="12.5" cy="17" r="1.7" fill="currentColor"/></svg>',
    ticket:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M4 7.5h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9v6" stroke="currentColor" stroke-width="1.4" stroke-dasharray="1.5 2.5"/></svg>',
    train:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect x="5" y="3.5" width="14" height="13" rx="3" stroke="currentColor" stroke-width="1.6"/><path d="M5 10h14M8.5 20l-1.5 2M15.5 20l1.5 2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="9" cy="13.5" r="1" fill="currentColor"/><circle cx="15" cy="13.5" r="1" fill="currentColor"/></svg>',
    food:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 3v8M6 11c0 4 2 6 4 10M16 3c-2 0-3 3-3 6s2 4 3 4 3-1 3-4-1-6-3-6zM16 13v8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    bed:
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M3 15v-3a2 2 0 012-2h14a2 2 0 012 2v3M3 15h18M3 15v4M21 15v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5 10V8a2 2 0 012-2h10a2 2 0 012 2v2" stroke="currentColor" stroke-width="1.7"/></svg>',
    calendar:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><rect x="3.5" y="5" width="17" height="15" rx="2.5" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    chevDown:
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus:
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    send:
      '<svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M4 12l16-7-5.5 16-2.8-6.2z" fill="#fff" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    thumbUp:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M7.5 10.5V20M7.5 10.5l3.6-6.4a1.8 1.8 0 013.3 1.1l-.7 3.3h4.4a2 2 0 012 2.4l-1.2 6a2 2 0 01-2 1.6H7.5M7.5 10.5H4V20h3.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    thumbDown:
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><g transform="rotate(180 12 12)"><path d="M7.5 10.5V20M7.5 10.5l3.6-6.4a1.8 1.8 0 013.3 1.1l-.7 3.3h4.4a2 2 0 012 2.4l-1.2 6a2 2 0 01-2 1.6H7.5M7.5 10.5H4V20h3.5" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></g></svg>',
  };

  // 地图底图，只是示意：西湖在西侧群山脚下，钱塘江横贯南边，运河穿过城北。
  const BASE_MAP = `
<rect width="1200" height="820" fill="#f1f6fc"/>
<g stroke="#e9eef5" stroke-width="1.4">
  <path d="M0 110 H1200"/><path d="M0 240 H1200"/><path d="M0 370 H1200"/><path d="M0 490 H1200"/><path d="M0 610 H1200"/>
  <path d="M260 0 V820"/><path d="M490 0 V820"/><path d="M720 0 V820"/><path d="M940 0 V820"/><path d="M1140 0 V820"/>
</g>
<!-- 地物整体向右挪 90：结果页的地图比较窄，这样行程所在的区域不会被裁掉 -->
<g transform="translate(90 0)">
<path d="M-90 690 h90 v130 h-90 z" fill="#cfe6f9"/>
<path d="M0 110 q110 -52 214 28 q72 58 42 192 q-20 122 -112 174 l-144 0 z" fill="#e6f2e4" opacity=".92"/>
<path d="M118 384 q92 -22 154 60 q42 62 0 132 l-154 0 z" fill="#e9f3e6" opacity=".8"/>
<path d="M330 300 C380 282 442 298 472 340 C494 380 484 442 462 500 C446 546 402 572 360 546 C324 520 304 460 309 400 C312 360 316 316 330 300 Z" fill="#cfe6f9"/>
<path d="M347 304 C352 380 356 470 366 540" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="M398 312 L445 322" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M0 690 q220 -46 430 6 q300 70 770 -8 l0 132 l-1200 0 z" fill="#cfe6f9"/>
<path d="M470 0 q40 92 172 150 q60 30 50 62" stroke="#d6e9fb" stroke-width="16" fill="none"/>
<path d="M690 0 q-10 92 -22 152" stroke="#d6e9fb" stroke-width="16" fill="none"/>
<g stroke="#e1e6ee" stroke-width="11" fill="none" stroke-linecap="round">
  <path d="M0 262 H1200"/>
  <path d="M470 262 q92 60 92 160 q0 90 -20 160 q-10 60 20 100"/>
  <path d="M300 612 H1200"/>
  <path d="M760 0 V612"/>
</g>
<g stroke="#ffffff" stroke-width="6.5" fill="none" stroke-linecap="round">
  <path d="M0 262 H1200"/>
  <path d="M470 262 q92 60 92 160 q0 90 -20 160 q-10 60 20 100"/>
  <path d="M300 612 H1200"/>
  <path d="M760 0 V612"/>
</g>
<path d="M-40 790 L1240 430" stroke="#f4e3ac" stroke-width="16" fill="none" stroke-linecap="round"/>
<path d="M-40 790 L1240 430" stroke="#fbf3d8" stroke-width="7" fill="none" stroke-linecap="round"/>
<text class="lbl-water" x="392" y="436" text-anchor="middle">西湖</text>
<text class="lbl-water" x="800" y="762" text-anchor="middle">钱塘江</text>
<text class="lbl-road" x="508" y="252">北山街</text>
<text class="lbl-road" x="560" y="602">南山路</text>
<text class="lbl-road" x="772" y="440">中河中路</text>
<text class="lbl-road" x="236" y="322">龙井路</text>
<text class="lbl-road" x="846" y="602">庆春路</text>
<text class="lbl-hw" x="838" y="560">中河高架</text>
<text class="lbl-road" x="612" y="108">大运河</text>
</g>`;

  // 演示线路：数据都是编的，地名用的是杭州真实地点。
  const trip = {
    title: '杭州 2 日：西湖环线、灵隐祈福与运河夜色',
    dayCount: 2,
    places: 12,
    savedAt: '14:32',
    city: '杭州',
    generatedAt: '12月6日',
    tips: [
      { icon: 'warm', title: '保暖', text: '12 月西湖边风大、早晚接近 0℃，山上更冷，带一件防风保暖的外套。' },
      { icon: 'ticket', title: '预约', text: '灵隐寺和雷峰塔都要提前一天在公众号实名预约，现场不售票。' },
      { icon: 'train', title: '交通', text: '第二天以公交为主，提前备好乘车码；从小河直街打车回酒店约 25 分钟。' },
      { icon: 'food', title: '吃什么', text: '楼外楼的西湖醋鱼、河坊街的定胜糕和葱包桧都值得试，人均 60–130 元。' },
    ],
    arrival: {
      from: '苏州',
      to: '杭州',
      depart: '08:05',
      arrive: '09:35',
      dur: '1 小时 30 分',
      fromStation: '苏州北',
      toStation: '杭州东',
      note: '高铁二等座约 ¥110，到达后乘地铁 1 号线直达湖滨',
    },
    weather: {
      range: '12月8日 – 12月9日 · 杭州',
      days: [
        { date: '12月8日', week: '周二', text: '多云', high: '11°', low: '3°', icon: 'cloudy' },
        { date: '12月9日', week: '周三', text: '小雨', high: '9°', low: '3°', icon: 'rain' },
      ],
    },
    budget: {
      total: 873,
      items: [
        { label: '门票', value: 115, color: '#2b6ef2' },
        { label: '餐饮', value: 358, color: '#f5893d' },
        { label: '住宿', value: 400, color: '#7a64f8' },
      ],
    },
    advice:
      '两天的景点集中在<b>西湖西侧</b>和<b>城北运河</b>一带，第一天以环湖步行为主，第二天上午去灵隐、傍晚转运河。12 月的杭州湿冷、早晚温差大，记得带保暖外套。',
    days: [
      {
        date: '12月8日',
        week: '周二',
        title: '西湖环线与河坊街',
        stats: '7 站 · 步行约 7.4 km',
        stops: [
          { n: 1, time: '09:00', kind: 'sight', name: '断桥残雪', x: 468, y: 300, note: '从白堤起点进景区，冬天清晨人少，湖面常有薄雾。', meta: ['免费', '建议停留 40 分钟'], leg: '<b>步行</b> 12 分钟 · 约 900 米' },
          { n: 2, time: '10:00', kind: 'sight', name: '曲院风荷', x: 318, y: 250, note: '冬天没有荷花，但曲桥和水杉林很适合慢慢走。', meta: ['免费', '★ 4.7', '建议停留 50 分钟'], leg: '<b>步行</b> 15 分钟 · 约 1.1 公里' },
          { n: 3, time: '12:00', kind: 'meal', name: '楼外楼（孤山店）', x: 386, y: 268, note: '西湖醋鱼、龙井虾仁是招牌，11:30 前到基本不用排队。', meta: ['人均 ¥128', '★ 4.4'], leg: '<b>步行</b> 10 分钟 · 约 700 米' },
          { n: 4, time: '13:30', kind: 'sight', name: '苏堤春晓', x: 360, y: 470, note: '由北向南走完整条约 2.8 公里，走累了可以坐观光车。', meta: ['免费', '建议停留 1 小时'], leg: '<b>步行</b> 20 分钟 · 约 1.5 公里' },
          { n: 5, time: '15:30', kind: 'sight', name: '雷峰塔', x: 470, y: 566, booking: '需提前在公众号实名预约，17:00 停止入园。', note: '登塔可以俯瞰整片西湖，日落前半小时光线最好。', meta: ['门票 ¥40', '★ 4.6', '建议停留 1.5 小时'], leg: '<b>打车</b> 8 分钟 · 约 2.3 公里', selected: true },
          { n: 6, time: '17:30', kind: 'shopping', name: '河坊街', x: 596, y: 540, note: '小吃集中在晚上，定胜糕、葱包桧都值得试。', meta: ['人均 ¥60', '建议停留 1.5 小时'], leg: '<b>步行</b> 14 分钟 · 约 1 公里', hover: true },
          { n: 7, time: '21:00', kind: 'lodging', name: '湖滨舒适型酒店', x: 745, y: 318, note: '距湖滨步行街约 10 分钟，按“舒适型”偏好筛选。', meta: ['约 ¥400 / 晚'], leg: '<b>次日 08:05</b> 公交 7 路 约 25 分钟', transit: true },
        ],
      },
      {
        date: '12月9日',
        week: '周三',
        title: '灵隐祈福与运河夜色',
        stats: '5 站 · 公交为主',
        stops: [
          { n: 8, time: '08:30', kind: 'sight', name: '灵隐寺', x: 292, y: 150, booking: '飞来峰门票和灵隐寺香花票分开购买，建议提前一天线上预约。', note: '8 点前到可以避开旅行团。', meta: ['门票 ¥75', '★ 4.7', '建议停留 2.5 小时'], leg: '<b>打车</b> 10 分钟 · 约 3 公里' },
          { n: 9, time: '11:00', kind: 'sight', name: '龙井村', x: 274, y: 322, note: '看完寺庙顺路过来，冬天也能喝到当年的龙井。', meta: ['免费', '建议停留 1 小时'], leg: '<b>步行</b> 8 分钟 · 约 500 米' },
          { n: 10, time: '12:00', kind: 'meal', name: '龙井路茶园农家菜', x: 338, y: 380, note: '东坡肉和笋干老鸭煲适合天冷的时候吃。', meta: ['人均 ¥90'], leg: '<b>公交 87 路 → 地铁 2 号线</b> 约 50 分钟', transit: true },
          { n: 11, time: '15:30', kind: 'sight', name: '拱宸桥', x: 700, y: 176, note: '京杭大运河南端终点，桥西历史街区可以慢慢逛。', meta: ['免费', '★ 4.5', '建议停留 1 小时'], leg: '<b>步行</b> 15 分钟 · 约 1.1 公里' },
          { n: 12, time: '17:30', kind: 'meal', name: '小河直街', x: 630, y: 128, note: '沿河吃晚饭，之后打车回酒店约 25 分钟。', meta: ['人均 ¥80'] },
        ],
      },
    ],
  };

  // 规划过程中地图上出现的候选地点。
  const CANDIDATES = [
    [520, 250], [610, 330], [470, 470], [590, 620], [700, 520], [500, 190],
    [250, 470], [780, 300], [860, 420], [640, 250], [300, 560], [800, 600],
  ];

  // ---------- 线路详情 ----------

  function stopHtml(stop) {
    const tools =
      '<div class="stop-tools"><button type="button">编辑</button><button type="button" class="danger">删除</button><button type="button">调整顺序</button></div>';
    return (
      `<div class="stop"><div class="stop-num">${stop.n}</div>` +
      `<div class="stop-card${stop.selected ? ' sel' : ''}${stop.hover ? ' hover' : ''}">` +
      `<div class="stop-row1"><span class="stop-time">${stop.time}</span><span class="stop-name">${stop.name}</span>` +
      `<span class="kind ${stop.kind}">${KIND_LABEL[stop.kind]}</span></div>` +
      (stop.booking ? `<div class="booking"><span class="ic">${ICONS.bell}</span><span>${stop.booking}</span></div>` : '') +
      (stop.note ? `<p class="stop-note">${stop.note}</p>` : '') +
      `<div class="stop-meta">${stop.meta.map((item) => `<span>${item}</span>`).join('')}</div>` +
      tools +
      `</div></div>` +
      (stop.leg ? `<div class="leg"><span class="lm"></span><span class="lt">${stop.leg}</span></div>` : '')
    );
  }

  function dayHtml(day, index, focusDay) {
    const focus = focusDay === index ? ' focus' : '';
    return (
      `<section class="card day${index ? ' d2' : ' d1'}${focus}">` +
      `<header class="day-head"><span class="day-pill">第 ${index + 1} 天</span><span class="dt">${day.date} ${day.week}</span>` +
      `<span class="ttl">${day.title}</span><span class="stat">${day.stats}</span></header>` +
      `<div class="day-tools"><button class="link" type="button">＋ 添加地点</button><button class="link" type="button">顺序优化</button>` +
      `<button class="link" type="button">添加备注</button></div>` +
      `<div class="timeline">${day.stops.map(stopHtml).join('')}</div></section>`
    );
  }

  function summaryHtml(stacked) {
    const weather = trip.weather.days
      .map(
        (day) =>
          `<div class="wx-row">${ICONS[day.icon]}<span class="d">${day.date}<small>${day.week}</small></span>` +
          `<span class="w">${day.text}</span><span class="t">${day.high}<small> / ${day.low}</small></span></div>`
      )
      .join('');
    const total = trip.budget.total;
    const bars = trip.budget.items
      .map((item) => `<i style="width:${(item.value / total) * 100}%;background:${item.color}"></i>`)
      .join('');
    const legend = trip.budget.items
      .map((item) => `<span><i style="background:${item.color}"></i>${item.label} ¥${item.value}</span>`)
      .join('');
    return (
      `<div class="summary${stacked ? ' stack' : ''}">` +
      `<section class="card tile"><div class="th"><span class="ic">${ICONS.sun}</span>天气<span class="sub">高德预报</span></div>${weather}` +
      `<div class="tiny">${trip.weather.range}</div></section>` +
      `<section class="card tile budget"><div class="th"><span class="ic">${ICONS.wallet}</span>预算<span class="sub">人均</span></div>` +
      `<div class="total"><b>¥${total}</b><span>不含往返大交通</span></div><div class="bars">${bars}</div>` +
      `<div class="blegend">${legend}</div></section>` +
      `</div>`
    );
  }

  // ---------- 规划结果页：左栏 AI小助手、中栏 行程详情 ----------

  function renderAiColumn(el, opts = {}) {
    const tips = trip.tips
      .map(
        (tip) =>
          `<li><span class="ti">${ICONS[tip.icon]}</span><span>${tip.title ? `<b>${tip.title}：</b>` : ''}${tip.text}</span></li>`
      )
      .join('');
    const thread = opts.conversation
      ? '<div class="ai-divider">本次对话</div>' +
        '<div class="msg user">带老人同行，第一天会不会太赶？</div>' +
        '<div class="msg bot">会有一点。第一天有 7 站、步行约 7 公里，对老人来说偏多。可以这样调整：' +
        '<ol><li>去掉苏堤北段，从楼外楼直接打车去雷峰塔；</li><li>午餐往后挪到 12:30，上午的节奏放慢一点；</li>' +
        '<li>下午在湖边茶室休息一小时，再上去看日落。</li></ol><span class="typing"><i></i><i></i><i></i></span></div>' +
        '<div class="msg-actions"><button type="button">按建议调整第一天</button><button type="button">只去掉苏堤</button></div>'
      : `<p class="ai-note">${trip.advice}</p>` +
        `<div class="ai-from">以上内容由 AI 生成于 ${trip.generatedAt}` +
        `<span class="fb"><button type="button" title="有帮助" aria-label="有帮助">${ICONS.thumbUp}</button>` +
        `<button type="button" title="没帮助" aria-label="没帮助">${ICONS.thumbDown}</button></span></div>`;
    const chips = opts.conversation
      ? ['第一天下雨怎么调整？', '附近有什么好吃的？', '最后一站怎么回酒店？']
      : ['改成 1 天', '改成 3 天', '节奏更宽松', '多安排美食'];

    el.innerHTML =
      `<div class="ai-head"><span class="ava">${ICONS.spark}</span><div class="tt"><b>AI小助手</b><small>基于这条线路回答</small></div>` +
      `<button class="icon-btn" type="button" title="新对话" aria-label="新对话">${ICONS.plus}</button>` +
      `<button class="icon-btn" type="button" title="收起" aria-label="收起">${ICONS.chevDown}</button></div>` +
      `<div class="ai-body"><section class="tip-sec"><div class="h">出行贴士</div><ul class="tips">${tips}</ul></section>${thread}` +
      `<section class="follow"><div class="q">${opts.conversation ? '还可以问我' : '需要我帮你调整吗？'}</div>` +
      `<div class="chips">${chips.map((text) => `<button class="chip" type="button">${text}</button>`).join('')}</div></section></div>` +
      `<div class="ai-input"><textarea class="msg-input" rows="1" placeholder="任何和这条线路有关的问题都可以问我"></textarea>` +
      `<button class="msg-send" type="button" title="发送" aria-label="发送">${ICONS.send}</button></div>`;
  }

  /** 每天一张“路线链”卡片：一眼看完这天的顺序。 */
  function overviewHtml() {
    const lows = trip.weather.days.map((day) => Number.parseInt(day.low, 10));
    const highs = trip.weather.days.map((day) => Number.parseInt(day.high, 10));
    const weatherText = `${trip.weather.days.map((day) => day.text).join('转')} ${Math.min(...lows)}–${Math.max(...highs)}°`;
    const cards = trip.days
      .map((day, index) => {
        const chain = day.stops
          .map((stop) => (stop.kind === 'lodging' ? `<span class="stay">住在${trip.city}</span>` : stop.name.replace(/（.*?）/g, '')))
          .join('<i>→</i>');
        return (
          `<button class="ov-card${index ? ' d2' : ''}" type="button" data-goto="day-${index}">` +
          `<b>第 ${index + 1} 天 <span>${day.date} ${day.week} · ${day.title}</span></b><div class="chain">${chain}</div></button>`
        );
      })
      .join('');
    return (
      `<div class="mini-sum">` +
      `<button class="mini" type="button" data-tab="summary"><span class="l">${ICONS.cloudy}天气</span><b>${weatherText}</b><small>高德预报，点开看逐日</small></button>` +
      `<button class="mini" type="button" data-tab="summary"><span class="l">${ICONS.wallet}预算</span><b>¥${trip.budget.total} <small>/ 人</small></b><small>门票、餐饮、住宿</small></button>` +
      `</div><section><h3 class="sec-h">总览 <em>点某一天可以直接跳过去</em></h3>${cards}</section>`
    );
  }

  function arrivalHtml() {
    const ride = trip.arrival;
    return (
      `<section class="card arrive"><div class="ah"><span class="ic">${ICONS.train}</span>如何从${ride.from}到${ride.to}` +
      `<span class="tiny">设置出发地后自动给出</span></div>` +
      `<div class="seg"><button type="button">飞机</button><button class="on" type="button">火车</button><button type="button">驾车</button></div>` +
      `<div class="ride"><div class="r1"><b>${ride.depart}</b><span>${ride.fromStation}</span><span class="ln"></span><span class="dur">${ride.dur}</span>` +
      `<span class="ln"></span><b>${ride.arrive}</b><span>${ride.toStation}</span></div><div class="r2">${ride.note}</div></div></section>`
    );
  }

  function renderPlanColumn(el, opts = {}) {
    el.innerHTML =
      `<div class="plan-tabs"><button class="on" type="button" data-tab="itinerary">行程详情</button>` +
      `<button type="button" data-tab="summary">天气与预算</button></div>` +
      `<div class="plan-body" data-pane="itinerary">` +
      `<div class="daypills"><button class="on" type="button" data-goto="top">总览</button>` +
      trip.days.map((day, index) => `<button type="button" data-goto="day-${index}">第 ${index + 1} 天</button>`).join('') +
      `<button class="add" type="button">＋ 新增一天</button></div>` +
      overviewHtml() +
      trip.days.map((day, index) => `<div id="day-${index}">${dayHtml(day, index, opts.focusDay)}</div>`).join('') +
      arrivalHtml() +
      `</div><div class="plan-body" data-pane="summary" hidden>${summaryHtml(true)}</div>`;
    wireResult(el);
  }

  /** 标签页与日程胶囊的切换；正式实现时由 Vue 的状态管理接管。 */
  function wireResult(planEl) {
    planEl.addEventListener('click', (event) => {
      const tabButton = event.target.closest('[data-tab]');
      if (tabButton) {
        const name = tabButton.dataset.tab;
        planEl.querySelectorAll('.plan-tabs [data-tab]').forEach((button) => button.classList.toggle('on', button.dataset.tab === name));
        planEl.querySelectorAll('[data-pane]').forEach((pane) => {
          pane.hidden = pane.dataset.pane !== name;
        });
        return;
      }
      const goto = event.target.closest('[data-goto]');
      if (!goto) return;
      const target = goto.dataset.goto;
      const body = planEl.querySelector('[data-pane="itinerary"]');
      planEl.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.pane !== 'itinerary';
      });
      planEl.querySelectorAll('.plan-tabs [data-tab]').forEach((button) => button.classList.toggle('on', button.dataset.tab === 'itinerary'));
      planEl.querySelectorAll('.daypills [data-goto]').forEach((button) => button.classList.toggle('on', button.dataset.goto === target));
      if (target === 'top') {
        body.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        planEl.querySelector(`#${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  // ---------- 地图 ----------

  function pinSvg(n, cls, x, y) {
    return (
      `<g class="pin ${cls}" transform="translate(${x} ${y})">` +
      `<path d="M0 -40 C-18 -40 -30 -27 -30 -11 C-30 8 -9 20 0 27 C9 20 30 8 30 -11 C30 -27 18 -40 0 -40Z"/>` +
      `<text x="0" y="-9">${n}</text></g>`
    );
  }

  /** 两站之间连一条略带弧度的线，看起来像路，而不是直线距离。 */
  function legPath(from, to, side) {
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = len * 0.14 * side;
    return `M${from.x} ${from.y} Q${mx + (-dy / len) * k} ${my + (dx / len) * k} ${to.x} ${to.y}`;
  }

  function paintTripMap(svg, opts = {}) {
    const parts = [BASE_MAP];
    const routes = [];
    trip.days.forEach((day, dayIndex) => {
      day.stops.forEach((stop, i) => {
        const next = day.stops[i + 1];
        if (next) routes.push({ d: legPath(stop, next, i % 2 ? -1 : 1), dash: Boolean(next.transit), cls: dayIndex ? 'd2' : 'd1' });
      });
      // 前一天最后一站（通常是酒店）到次日第一站，用灰色虚线连起来。
      const nextDay = trip.days[dayIndex + 1];
      if (nextDay) routes.push({ d: legPath(day.stops[day.stops.length - 1], nextDay.stops[0], 1), dash: true, cls: 'link' });
    });
    // 先用白色描边打底，再画彩色线，路线压在道路上也看得清。
    // 标记和路线跟底图用同一个偏移，保证地点落在对应的地物上。
    parts.push('<g transform="translate(90 0)">');
    for (const r of routes) parts.push(`<path class="rt-case" d="${r.d}"/>`);
    for (const r of routes) parts.push(`<path class="rt ${r.cls}${r.dash ? ' dash' : ''}" d="${r.d}"/>`);
    trip.days.forEach((day, dayIndex) => {
      day.stops.forEach((stop) => {
        const cls = (dayIndex ? 'd2' : 'd1') + (stop.kind === 'lodging' ? ' stay' : '');
        if (opts.select === stop.n) parts.push(`<circle class="halo" cx="${stop.x}" cy="${stop.y - 14}" r="40"/>`);
        parts.push(pinSvg(stop.n, cls, stop.x, stop.y));
      });
    });
    parts.push('</g>');
    svg.innerHTML = parts.join('');
  }

  function paintPlanningMap(svg, opts = {}) {
    const parts = [BASE_MAP];
    parts.push('<g transform="translate(90 0)">');
    if (opts.candidates) {
      for (const [x, y] of CANDIDATES) parts.push(`<circle class="cand" cx="${x}" cy="${y}" r="8"/>`);
    }
    if (opts.city) {
      parts.push(
        `<g class="pin city" transform="translate(560 400)">` +
          `<path d="M0 -32 C-17 -32 -28 -19 -28 -4 C-28 16 0 36 0 36 C0 36 28 16 28 -4 C28 -19 17 -32 0 -32Z"/>` +
          `<circle cx="0" cy="-6" r="7.5" fill="#fff"/></g>` +
          `<text class="lbl-city" x="598" y="386">杭州</text>`
      );
    }
    parts.push('</g>');
    svg.innerHTML = parts.join('');
  }

  /** 把一个 HTML 浮层放到地图的某个坐标上（底图是裁切显示的，所以要按比例换算）。 */
  function place(el, x, y) {
    const svg = document.getElementById('mapSvg');
    const apply = () => {
      const rect = svg.getBoundingClientRect();
      const scale = Math.max(rect.width / W, rect.height / H);
      el.style.left = `${(rect.width - W * scale) / 2 + (x + 90) * scale}px`;
      el.style.top = `${(rect.height - H * scale) / 2 + y * scale}px`;
    };
    apply();
    window.addEventListener('resize', apply);
  }

  // ---------- 规划进度 ----------

  const STEPS = [
    { title: '确认目的地', done: '杭州 · 浙江省' },
    { title: '收集景点与美食', done: '找到 23 个候选，按评分与位置筛出 12 个' },
    { title: '查询天气', done: '未来 4 天多云转小雨' },
    { title: '生成行程' },
    { title: '保存线路', wait: '完成后出现在“我的线路”里' },
  ];

  const PLAN_STATES = {
    running: {
      icon: `<div class="pp-ic"><span class="ring"></span>${ICONS.spark}</div>`,
      title: '正在规划：杭州 2 日',
      sub: '灵活时间 · 2 天 · 12 月 · 自然风光 · 节奏宽松',
      percent: 64,
      stepState: ['done', 'done', 'done', 'run', 'wait'],
      runText: '正在编排第 2 天',
      foot: '<span class="time">离开页面不会中断规划</span><button class="btn-outline" type="button">取消规划</button>',
    },
    failed: {
      icon: '<div class="pp-ic fail">!</div>',
      title: '规划没有完成',
      sub: '杭州 2 日 · 用时 2 分 06 秒',
      percent: 64,
      stepState: ['done', 'done', 'done', 'fail', 'wait'],
      failText: '已重试 3 次，行程仍未通过校验',
      banner:
        '<div class="banner fail"><div><b>模型返回的行程没有通过校验</b>有地点缺少坐标，地图上画不出来。重试一次通常就能通过；反复失败的话，可以在设置里换个模型。</div></div>',
      foot: '<button class="btn-ai" type="button">重新规划</button><button class="btn-outline" type="button">打开设置</button><button class="link" type="button">查看详情</button>',
    },
    cancelled: {
      icon: `<div class="pp-ic stop">${ICONS.pause}</div>`,
      title: '已取消规划',
      sub: '杭州 2 日 · 用时 48 秒',
      percent: 42,
      stepState: ['done', 'done', 'done', 'stop', 'wait'],
      stopText: '已停止，没有生成行程',
      banner: '<div class="banner info"><div><b>已按你的要求停止</b>已收集的 12 个候选地点会保留，重新规划时可以直接使用。</div></div>',
      foot: '<button class="btn-ai" type="button">重新规划</button><button class="btn-outline" type="button">手动创建线路</button>',
    },
    unconfigured: {
      icon: `<div class="pp-ic stop">${ICONS.gear}</div>`,
      title: '还没有配置模型',
      sub: '配置好之后，AI 就能按目的地和偏好规划行程',
      percent: 0,
      stepState: ['wait', 'wait', 'wait', 'wait', 'wait'],
      banner:
        '<div class="banner warn"><div><b>缺少模型服务配置</b>地图数据已就绪，只差模型。填好接口地址和 Key 就能开始规划。</div></div>',
      foot: '<button class="btn-ai" type="button">打开设置</button><button class="btn-outline" type="button">手动创建线路</button>',
    },
  };

  function planningPanel(state) {
    const s = PLAN_STATES[state];
    const steps = STEPS.map((step, i) => {
      const st = s.stepState[i];
      let icon = '';
      let text = '';
      if (st === 'done') {
        icon = '✓';
        text = step.done;
      } else if (st === 'run') {
        text = `${s.runText}<span class="typing"><i></i><i></i><i></i></span>`;
      } else if (st === 'fail') {
        icon = '!';
        text = s.failText;
      } else if (st === 'stop') {
        icon = '–';
        text = s.stopText;
      } else {
        text = step.wait || '';
      }
      return `<div class="step ${st}"><span class="ic">${icon}</span><div><b>${step.title}</b>${text ? `<p>${text}</p>` : ''}</div></div>`;
    }).join('');
    const progCls = state === 'failed' ? ' fail' : state === 'cancelled' ? ' stop' : '';
    const stepNo = s.stepState.lastIndexOf('done') + 1;
    const meta =
      state === 'unconfigured'
        ? '<div class="prog-meta"><span>等待配置</span><span>共 5 步</span></div>'
        : `<div class="prog-meta"><span>第 ${Math.min(stepNo + 1, 5)} 步，共 5 步</span><span>${state === 'running' ? '已用时 1 分 12 秒' : ''}</span></div>`;
    return (
      `<section class="card pp"><div class="pp-head">${s.icon}<div><h2>${s.title}</h2><p>${s.sub}</p></div></div>` +
      `<div class="prog${progCls}"><i style="width:${s.percent}%"></i></div>${meta}` +
      (s.banner || '') +
      `<div class="steps">${steps}</div><div class="pp-foot">${s.foot}</div></section>`
    );
  }

  // ---------- 静态稿导航（仅评审用） ----------

  const NAV = [
    ['index.html', '首页'],
    ['trip.html', '线路详情'],
    ['planning.html', '规划进度'],
    ['chat.html', '助手对话'],
    ['settings.html', '设置'],
    ['states.html', '状态一览'],
  ];

  function review(el, active, extra) {
    el.innerHTML =
      '<span>静态稿</span>' +
      NAV.map(([href, label]) => `<a class="${href === active ? 'on' : ''}" href="${href}">${label}</a>`).join('') +
      (extra ? `<i class="rv-sep"></i>${extra}` : '');
  }

  /** 把页面里的 <i data-icon="名称"></i> 换成对应的图标。 */
  function fillIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = ICONS[el.dataset.icon] || '';
    });
  }

  window.Demo = {
    ICONS,
    KIND_LABEL,
    trip,
    renderAiColumn,
    renderPlanColumn,
    paintTripMap,
    paintPlanningMap,
    place,
    planningPanel,
    review,
    fillIcons,
  };
})();
