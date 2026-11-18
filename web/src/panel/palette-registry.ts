export type Palette = {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  soft: string;
  border: string;
  highlight: string;
  glow: string;
  glowSoft: string;
  page: string;
  pageMid: string;
  sidebar: string;
  panel: string;
  panelAlt: string;
  panelRaised: string;
  field: string;
  note: string;
  line: string;
  grid: string;
};

export const palettes: Palette[] = [
  {id:'teal',name:'فیروزه‌ای',primary:'#0fae9e',secondary:'#23ddc6',soft:'#10332f',border:'#1f675d',highlight:'#88f1dd',glow:'#00d7bc24',glowSoft:'#00d7bc10',page:'#07100f',pageMid:'#0a1917',sidebar:'#071310',panel:'#0d1c1a',panelAlt:'#10221f',panelRaised:'#142a26',field:'#091715',note:'#102a25',line:'#193b37',grid:'#68c9b31d'},
  {id:'blue',name:'آبی',primary:'#4d91ff',secondary:'#73b6ff',soft:'#142d4d',border:'#315b8e',highlight:'#a8d1ff',glow:'#4d91ff24',glowSoft:'#4d91ff10',page:'#080e18',pageMid:'#0d1728',sidebar:'#070e19',panel:'#0e1927',panelAlt:'#122033',panelRaised:'#172944',field:'#0a1422',note:'#14263c',line:'#263951',grid:'#76a9f01d'},
  {id:'mint',name:'سبز نعنایی',primary:'#30b779',secondary:'#72dfa8',soft:'#143528',border:'#2f704f',highlight:'#a3e7bf',glow:'#30b77924',glowSoft:'#30b77910',page:'#08120d',pageMid:'#0b1a12',sidebar:'#08140e',panel:'#0e1d14',panelAlt:'#12251a',panelRaised:'#193323',field:'#0a1710',note:'#132a1c',line:'#214132',grid:'#74d69a1d'},
  {id:'amber',name:'کهربایی',primary:'#d79825',secondary:'#f2bd55',soft:'#38290f',border:'#806021',highlight:'#f7d58b',glow:'#d7982524',glowSoft:'#d7982510',page:'#151108',pageMid:'#20170a',sidebar:'#171207',panel:'#21190b',panelAlt:'#29200e',panelRaised:'#38290f',field:'#191407',note:'#34230c',line:'#493815',grid:'#e2b7521d'},
  {id:'coral',name:'مرجانی',primary:'#d56450',secondary:'#f58d78',soft:'#3b211e',border:'#7b453c',highlight:'#ffb2a3',glow:'#d5645024',glowSoft:'#d5645010',page:'#160d0c',pageMid:'#21110f',sidebar:'#170c0b',panel:'#211412',panelAlt:'#2b1916',panelRaised:'#39211d',field:'#190f0d',note:'#35201b',line:'#4b2b28',grid:'#e88b741d'},
  {id:'rose',name:'رز',primary:'#ef668f',secondary:'#ff9bb7',soft:'#3b1d2d',border:'#85445f',highlight:'#ffb0cb',glow:'#ef668f24',glowSoft:'#ef668f10',page:'#160a11',pageMid:'#200d17',sidebar:'#150913',panel:'#20111a',panelAlt:'#2a1522',panelRaised:'#3b1d2d',field:'#180c14',note:'#351a28',line:'#4b2637',grid:'#ed83aa1d'},
  {id:'violet',name:'بنفش',primary:'#9675f4',secondary:'#b8a3ff',soft:'#271d43',border:'#5d4b93',highlight:'#d2c3ff',glow:'#9675f424',glowSoft:'#9675f410',page:'#100c1a',pageMid:'#19102a',sidebar:'#100b1b',panel:'#191326',panelAlt:'#211a32',panelRaised:'#271d43',field:'#110d1c',note:'#281c3e',line:'#392c58',grid:'#aa94f21d'},
  {id:'ice',name:'یخی',primary:'#36a8ca',secondary:'#65d0e5',soft:'#12303b',border:'#26586b',highlight:'#8edfeb',glow:'#36a8ca24',glowSoft:'#36a8ca10',page:'#081219',pageMid:'#0c1b25',sidebar:'#07141b',panel:'#0e1c25',panelAlt:'#122632',panelRaised:'#12303b',field:'#09151c',note:'#142a34',line:'#20404b',grid:'#6dc9dd1d'},
];

export const legacyPalettes: Record<string, string> = {
  'aqua-blue':'teal','sky-violet':'blue','mint-blue':'mint','lime-mint':'mint',
  sunset:'amber',ember:'coral','coral-red':'coral',rose:'rose',
  'magenta-violet':'violet','red-indigo':'rose','purple-blue':'violet',ultramarine:'blue',
};
