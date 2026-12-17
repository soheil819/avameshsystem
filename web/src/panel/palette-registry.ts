export type Palette = {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  soft: string;
  border: string;
  highlight: string;
  deep: string;
};

export const palettes: Palette[] = [
  {id:'teal',name:'فیروزه‌ای',primary:'#0fae9e',secondary:'#23ddc6',soft:'#10332f',border:'#1f675d',highlight:'#88f1dd',deep:'#106258'},
  {id:'blue',name:'آبی',primary:'#4d91ff',secondary:'#73b6ff',soft:'#142d4d',border:'#315b8e',highlight:'#a8d1ff',deep:'#235497'},
  {id:'mint',name:'سبز نعنایی',primary:'#30b779',secondary:'#72dfa8',soft:'#143528',border:'#2f704f',highlight:'#a3e7bf',deep:'#17613e'},
  {id:'amber',name:'کهربایی',primary:'#d79825',secondary:'#f2bd55',soft:'#38290f',border:'#806021',highlight:'#f7d58b',deep:'#754909'},
  {id:'coral',name:'مرجانی',primary:'#d56450',secondary:'#f58d78',soft:'#3b211e',border:'#7b453c',highlight:'#ffb2a3',deep:'#933d2e'},
  {id:'rose',name:'رز',primary:'#ef668f',secondary:'#ff9bb7',soft:'#3b1d2d',border:'#85445f',highlight:'#ffb0cb',deep:'#913254'},
  {id:'violet',name:'بنفش',primary:'#9675f4',secondary:'#b8a3ff',soft:'#271d43',border:'#5d4b93',highlight:'#d2c3ff',deep:'#583aa2'},
  {id:'ice',name:'یخی',primary:'#36a8ca',secondary:'#65d0e5',soft:'#12303b',border:'#26586b',highlight:'#8edfeb',deep:'#125c72'},
];

export const legacyPalettes: Record<string, string> = {
  'aqua-blue':'teal','sky-violet':'blue','mint-blue':'mint','lime-mint':'mint',
  sunset:'amber',ember:'coral','coral-red':'coral',rose:'rose',
  'magenta-violet':'violet','red-indigo':'rose','purple-blue':'violet',ultramarine:'blue',
};
