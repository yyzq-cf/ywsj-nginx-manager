"""地理信息中文映射 — 把 ip2region 输出的英文国家/省州/城市/运营商译成中文。

ip2region v4 库对境外 IP 返回英文（如 United States|California|San Francisco|Microsoft Corporation），
境内 IP 本身就是中文，因此这里做「按段精确匹配 + 中文原样透传 + 未知英文丢弃」。
"""
import re

_CJK = re.compile(r'[\u4e00-\u9fff]')


def has_cjk(s):
    return bool(s and _CJK.search(s))


COUNTRY_ZH = {
    'China': '中国', 'Hong Kong': '中国香港', 'Macau': '中国澳门', 'Taiwan': '中国台湾',
    'United States': '美国', 'United States of America': '美国', 'USA': '美国',
    'South Korea': '韩国', 'Korea': '韩国', 'Korea, Republic of': '韩国', 'North Korea': '朝鲜',
    'Japan': '日本', 'Singapore': '新加坡', 'Malaysia': '马来西亚', 'Indonesia': '印度尼西亚',
    'Thailand': '泰国', 'Vietnam': '越南', 'Viet Nam': '越南', 'Philippines': '菲律宾',
    'Cambodia': '柬埔寨', 'Laos': '老挝', 'Myanmar': '缅甸', 'Brunei': '文莱',
    'India': '印度', 'Pakistan': '巴基斯坦', 'Bangladesh': '孟加拉国', 'Sri Lanka': '斯里兰卡',
    'Nepal': '尼泊尔', 'Bhutan': '不丹', 'Maldives': '马尔代夫', 'Afghanistan': '阿富汗',
    'Kazakhstan': '哈萨克斯坦', 'Uzbekistan': '乌兹别克斯坦', 'Kyrgyzstan': '吉尔吉斯斯坦',
    'Tajikistan': '塔吉克斯坦', 'Turkmenistan': '土库曼斯坦', 'Mongolia': '蒙古',
    'Russia': '俄罗斯', 'Russian Federation': '俄罗斯', 'Ukraine': '乌克兰', 'Belarus': '白俄罗斯',
    'Moldova': '摩尔多瓦', 'Georgia': '格鲁吉亚', 'Armenia': '亚美尼亚', 'Azerbaijan': '阿塞拜疆',
    'Germany': '德国', 'France': '法国', 'United Kingdom': '英国', 'Great Britain': '英国',
    'Netherlands': '荷兰', 'Belgium': '比利时', 'Luxembourg': '卢森堡', 'Switzerland': '瑞士',
    'Austria': '奥地利', 'Italy': '意大利', 'Spain': '西班牙', 'Portugal': '葡萄牙',
    'Ireland': '爱尔兰', 'Denmark': '丹麦', 'Norway': '挪威', 'Sweden': '瑞典',
    'Finland': '芬兰', 'Iceland': '冰岛', 'Poland': '波兰', 'Czech Republic': '捷克',
    'Czechia': '捷克', 'Slovakia': '斯洛伐克', 'Hungary': '匈牙利', 'Romania': '罗马尼亚',
    'Bulgaria': '保加利亚', 'Greece': '希腊', 'Croatia': '克罗地亚', 'Slovenia': '斯洛文尼亚',
    'Serbia': '塞尔维亚', 'Bosnia and Herzegovina': '波黑', 'Montenegro': '黑山',
    'North Macedonia': '北马其顿', 'Albania': '阿尔巴尼亚', 'Lithuania': '立陶宛',
    'Latvia': '拉脱维亚', 'Estonia': '爱沙尼亚', 'Malta': '马耳他', 'Cyprus': '塞浦路斯',
    'Monaco': '摩纳哥', 'Andorra': '安道尔', 'San Marino': '圣马力诺', 'Liechtenstein': '列支敦士登',
    'Turkey': '土耳其', 'Türkiye': '土耳其', 'Israel': '以色列', 'Palestine': '巴勒斯坦',
    'Saudi Arabia': '沙特阿拉伯', 'United Arab Emirates': '阿联酋', 'Qatar': '卡塔尔',
    'Kuwait': '科威特', 'Bahrain': '巴林', 'Oman': '阿曼', 'Jordan': '约旦',
    'Lebanon': '黎巴嫩', 'Syria': '叙利亚', 'Iraq': '伊拉克', 'Iran': '伊朗',
    'Yemen': '也门', 'Egypt': '埃及', 'Libya': '利比亚', 'Tunisia': '突尼斯',
    'Algeria': '阿尔及利亚', 'Morocco': '摩洛哥', 'Sudan': '苏丹', 'Ethiopia': '埃塞俄比亚',
    'Kenya': '肯尼亚', 'Tanzania': '坦桑尼亚', 'Uganda': '乌干达', 'Rwanda': '卢旺达',
    'Nigeria': '尼日利亚', 'Ghana': '加纳', 'Senegal': '塞内加尔', 'Ivory Coast': '科特迪瓦',
    "Cote d'Ivoire": '科特迪瓦', 'Cameroon': '喀麦隆', 'Gabon': '加蓬', 'Angola': '安哥拉',
    'Zambia': '赞比亚', 'Zimbabwe': '津巴布韦', 'Botswana': '博茨瓦纳', 'Namibia': '纳米比亚',
    'Mozambique': '莫桑比克', 'Madagascar': '马达加斯加', 'Mauritius': '毛里求斯',
    'Seychelles': '塞舌尔', 'South Africa': '南非', 'Lesotho': '莱索托', 'Eswatini': '斯威士兰',
    'Malawi': '马拉维', 'Congo': '刚果(布)', 'DR Congo': '刚果(金)',
    'Democratic Republic of the Congo': '刚果(金)', 'Somalia': '索马里', 'Eritrea': '厄立特里亚',
    'Djibouti': '吉布提', 'Mali': '马里', 'Niger': '尼日尔', 'Chad': '乍得',
    'Burkina Faso': '布基纳法索', 'Benin': '贝宁', 'Togo': '多哥', 'Gambia': '冈比亚',
    'Guinea': '几内亚', 'Sierra Leone': '塞拉利昂', 'Liberia': '利比里亚',
    'Mauritania': '毛里塔尼亚', 'Cape Verde': '佛得角',
    'Canada': '加拿大', 'Mexico': '墨西哥', 'Guatemala': '危地马拉', 'Belize': '伯利兹',
    'Honduras': '洪都拉斯', 'El Salvador': '萨尔瓦多', 'Nicaragua': '尼加拉瓜',
    'Costa Rica': '哥斯达黎加', 'Panama': '巴拿马', 'Cuba': '古巴', 'Jamaica': '牙买加',
    'Haiti': '海地', 'Dominican Republic': '多米尼加', 'Puerto Rico': '波多黎各',
    'Trinidad and Tobago': '特立尼达和多巴哥', 'Bahamas': '巴哈马', 'Barbados': '巴巴多斯',
    'Colombia': '哥伦比亚', 'Venezuela': '委内瑞拉', 'Ecuador': '厄瓜多尔', 'Peru': '秘鲁',
    'Bolivia': '玻利维亚', 'Brazil': '巴西', 'Chile': '智利', 'Argentina': '阿根廷',
    'Paraguay': '巴拉圭', 'Uruguay': '乌拉圭', 'Guyana': '圭亚那', 'Suriname': '苏里南',
    'Australia': '澳大利亚', 'New Zealand': '新西兰', 'Fiji': '斐济',
    'Papua New Guinea': '巴布亚新几内亚', 'New Caledonia': '新喀里多尼亚',
    'Greenland': '格陵兰', 'Bermuda': '百慕大', 'Cayman Islands': '开曼群岛',
    'British Virgin Islands': '英属维尔京群岛', 'Gibraltar': '直布罗陀', 'Jersey': '泽西',
    'Isle of Man': '马恩岛', 'Faroe Islands': '法罗群岛', 'Aruba': '阿鲁巴',
    'Reserved': '保留地址', '0': '',
}

# 省 / 州 / 一级行政区
SUBDIV_ZH = {
    'California': '加利福尼亚', 'Virginia': '弗吉尼亚', 'Texas': '得克萨斯',
    'New York': '纽约', 'Washington': '华盛顿', 'Illinois': '伊利诺伊',
    'Florida': '佛罗里达', 'Massachusetts': '马萨诸塞', 'Georgia': '佐治亚',
    'Colorado': '科罗拉多', 'Arizona': '亚利桑那', 'Oregon': '俄勒冈',
    'New Jersey': '新泽西', 'Ohio': '俄亥俄', 'Michigan': '密歇根',
    'Pennsylvania': '宾夕法尼亚', 'North Carolina': '北卡罗来纳',
    'South Carolina': '南卡罗来纳', 'Tennessee': '田纳西', 'Missouri': '密苏里',
    'Utah': '犹他', 'Nevada': '内华达', 'Minnesota': '明尼苏达', 'Maryland': '马里兰',
    'Indiana': '印第安纳', 'Wisconsin': '威斯康星', 'Connecticut': '康涅狄格',
    'Iowa': '艾奥瓦', 'Kansas': '堪萨斯', 'Kentucky': '肯塔基', 'Louisiana': '路易斯安那',
    'Alabama': '阿拉巴马', 'Oklahoma': '俄克拉何马', 'Nebraska': '内布拉斯加',
    'New Mexico': '新墨西哥', 'Mississippi': '密西西比', 'Arkansas': '阿肯色',
    'Hawaii': '夏威夷', 'Alaska': '阿拉斯加', 'Idaho': '爱达荷', 'Maine': '缅因',
    'New Hampshire': '新罕布什尔', 'Rhode Island': '罗得岛', 'Vermont': '佛蒙特',
    'Delaware': '特拉华', 'North Dakota': '北达科他', 'South Dakota': '南达科他',
    'Montana': '蒙大拿', 'Wyoming': '怀俄明', 'West Virginia': '西弗吉尼亚',
    'Ontario': '安大略', 'Quebec': '魁北克', 'British Columbia': '不列颠哥伦比亚',
    'Alberta': '艾伯塔', 'Manitoba': '马尼托巴', 'Saskatchewan': '萨斯喀彻温',
    'Nova Scotia': '新斯科舍', 'Newfoundland': '纽芬兰',
    'England': '英格兰', 'Scotland': '苏格兰', 'Wales': '威尔士',
    'Northern Ireland': '北爱尔兰', 'Bavaria': '巴伐利亚', 'Hesse': '黑森',
    'North Rhine-Westphalia': '北莱茵-威斯特法伦', 'Baden-Wurttemberg': '巴登-符腾堡',
    'Saxony': '萨克森', 'Lombardy': '伦巴第', 'Lazio': '拉齐奥',
    'Catalonia': '加泰罗尼亚', 'Andalusia': '安达卢西亚', 'Madrid': '马德里',
    'Ile-de-France': '法兰西岛', 'Provence-Alpes-Cote d\'Azur': '普罗旺斯',
    'Tokyo': '东京都', 'Osaka': '大阪府', 'Seoul': '首尔', 'Busan': '釜山',
    'Gyeonggi-do': '京畿道', 'Kyoto': '京都府', 'Hokkaido': '北海道',
    'Aichi': '爱知县', 'Fukuoka': '福冈县', 'Singapore': '新加坡',
    'Kuala Lumpur': '吉隆坡', 'Selangor': '雪兰莪', 'Jakarta': '雅加达',
    'Bangkok': '曼谷', 'Metro Manila': '马尼拉都会区', 'Ho Chi Minh': '胡志明市',
    'Hanoi': '河内', 'Moscow': '莫斯科', 'Moscow City': '莫斯科',
    'Saint Petersburg': '圣彼得堡', 'Kyiv': '基辅', 'Kiev': '基辅',
    'Istanbul': '伊斯坦布尔', 'Ankara': '安卡拉', 'Dubai': '迪拜',
    'Abu Dhabi': '阿布扎比', 'Riyadh': '利雅得', 'Tel Aviv': '特拉维夫',
    'New South Wales': '新南威尔士', 'Victoria': '维多利亚', 'Queensland': '昆士兰',
    'Western Australia': '西澳大利亚', 'South Australia': '南澳大利亚',
    'Auckland': '奥克兰', 'Sao Paulo': '圣保罗', 'Rio de Janeiro': '里约热内卢',
    'Buenos Aires': '布宜诺斯艾利斯', 'Santiago': '圣地亚哥', 'Lima': '利马',
    'Bogota': '波哥大', 'Mexico City': '墨西哥城', 'Distrito Federal': '联邦区',
    'Cairo': '开罗', 'Gauteng': '豪登', 'Western Cape': '西开普',
    'Lagos': '拉各斯', 'Nairobi': '内罗毕',
}

# 城市 / 区县
CITY_ZH = {
    'San Francisco': '旧金山', 'Los Angeles': '洛杉矶', 'San Jose': '圣何塞',
    'Santa Clara': '圣克拉拉', 'Sunnyvale': '森尼韦尔', 'Fremont': '弗里蒙特',
    'Palo Alto': '帕洛阿尔托', 'Mountain View': '山景城', 'Oakland': '奥克兰',
    'Sacramento': '萨克拉门托', 'San Diego': '圣迭戈', 'Irvine': '尔湾',
    'New York City': '纽约', 'Manhattan': '曼哈顿', 'Brooklyn': '布鲁克林',
    'Buffalo': '布法罗', 'Seattle': '西雅图', 'Bellevue': '贝尔维尤',
    'Redmond': '雷德蒙德', 'Chicago': '芝加哥', 'Dallas': '达拉斯',
    'Houston': '休斯敦', 'Austin': '奥斯汀', 'San Antonio': '圣安东尼奥',
    'Miami': '迈阿密', 'Atlanta': '亚特兰大', 'Boston': '波士顿',
    'Washington': '华盛顿', 'Ashburn': '阿什本', 'Sterling': '斯特灵',
    'Denver': '丹佛', 'Phoenix': '凤凰城', 'Portland': '波特兰',
    'Las Vegas': '拉斯维加斯', 'Philadelphia': '费城', 'Pittsburgh': '匹兹堡',
    'Detroit': '底特律', 'Minneapolis': '明尼阿波利斯', 'St. Louis': '圣路易斯',
    'Kansas City': '堪萨斯城', 'Charlotte': '夏洛特', 'Raleigh': '罗利',
    'Nashville': '纳什维尔', 'Salt Lake City': '盐湖城', 'Honolulu': '檀香山',
    'Toronto': '多伦多', 'Montreal': '蒙特利尔', 'Vancouver': '温哥华',
    'Ottawa': '渥太华', 'Calgary': '卡尔加里', 'Edmonton': '埃德蒙顿',
    'London': '伦敦', 'Manchester': '曼彻斯特', 'Birmingham': '伯明翰',
    'Leeds': '利兹', 'Glasgow': '格拉斯哥', 'Edinburgh': '爱丁堡',
    'Dublin': '都柏林', 'Amsterdam': '阿姆斯特丹', 'Rotterdam': '鹿特丹',
    'Brussels': '布鲁塞尔', 'Frankfurt': '法兰克福', 'Frankfurt am Main': '法兰克福',
    'Berlin': '柏林', 'Munich': '慕尼黑', 'Hamburg': '汉堡', 'Cologne': '科隆',
    'Dusseldorf': '杜塞尔多夫', 'Stuttgart': '斯图加特', 'Nuremberg': '纽伦堡',
    'Paris': '巴黎', 'Marseille': '马赛', 'Lyon': '里昂', 'Toulouse': '图卢兹',
    'Madrid': '马德里', 'Barcelona': '巴塞罗那', 'Valencia': '巴伦西亚',
    'Rome': '罗马', 'Milan': '米兰', 'Naples': '那不勒斯', 'Turin': '都灵',
    'Lisbon': '里斯本', 'Porto': '波尔图', 'Zurich': '苏黎世', 'Geneva': '日内瓦',
    'Bern': '伯尔尼', 'Vienna': '维也纳', 'Prague': '布拉格', 'Warsaw': '华沙',
    'Krakow': '克拉科夫', 'Budapest': '布达佩斯', 'Bucharest': '布加勒斯特',
    'Sofia': '索非亚', 'Athens': '雅典', 'Belgrade': '贝尔格莱德',
    'Zagreb': '萨格勒布', 'Ljubljana': '卢布尔雅那', 'Bratislava': '布拉迪斯拉发',
    'Copenhagen': '哥本哈根', 'Stockholm': '斯德哥尔摩', 'Oslo': '奥斯陆',
    'Helsinki': '赫尔辛基', 'Reykjavik': '雷克雅未克', 'Tallinn': '塔林',
    'Riga': '里加', 'Vilnius': '维尔纽斯', 'Minsk': '明斯克', 'Almaty': '阿拉木图',
    'Tashkent': '塔什干', 'Baku': '巴库', 'Yerevan': '埃里温', 'Tbilisi': '第比利斯',
    'Chisinau': '基希讷乌', 'Tokyo': '东京', 'Osaka': '大阪', 'Yokohama': '横滨',
    'Nagoya': '名古屋', 'Kyoto': '京都', 'Kobe': '神户', 'Fukuoka': '福冈',
    'Sapporo': '札幌', 'Seoul': '首尔', 'Busan': '釜山', 'Incheon': '仁川',
    'Daegu': '大邱', 'Daejeon': '大田', 'Gwangju': '光州', 'Ulsan': '蔚山',
    'Hong Kong': '香港', 'Kowloon': '九龙', 'Taipei': '台北', 'Kaohsiung': '高雄',
    'Taichung': '台中', 'Macau': '澳门', 'Bangkok': '曼谷', 'Chiang Mai': '清迈',
    'Jakarta': '雅加达', 'Surabaya': '泗水', 'Bandung': '万隆',
    'Kuala Lumpur': '吉隆坡', 'Penang': '槟城', 'Johor Bahru': '新山',
    'Manila': '马尼拉', 'Makati': '马卡蒂', 'Cebu': '宿务',
    'Hanoi': '河内', 'Ho Chi Minh City': '胡志明市', 'Da Nang': '岘港',
    'Phnom Penh': '金边', 'Vientiane': '万象', 'Yangon': '仰光', 'Naypyidaw': '内比都',
    'Mumbai': '孟买', 'New Delhi': '新德里', 'Delhi': '德里', 'Bangalore': '班加罗尔',
    'Bengaluru': '班加罗尔', 'Chennai': '金奈', 'Hyderabad': '海得拉巴',
    'Kolkata': '加尔各答', 'Pune': '浦那', 'Ahmedabad': '艾哈迈达巴德',
    'Karachi': '卡拉奇', 'Lahore': '拉合尔', 'Islamabad': '伊斯兰堡',
    'Dhaka': '达卡', 'Chittagong': '吉大港', 'Colombo': '科伦坡',
    'Kathmandu': '加德满都', 'Kabul': '喀布尔', 'Tehran': '德黑兰',
    'Isfahan': '伊斯法罕', 'Baghdad': '巴格达', 'Erbil': '埃尔比勒',
    'Dubai': '迪拜', 'Sharjah': '沙迦', 'Abu Dhabi': '阿布扎比',
    'Riyadh': '利雅得', 'Jeddah': '吉达', 'Dammam': '达曼', 'Mecca': '麦加',
    'Doha': '多哈', 'Kuwait City': '科威特城', 'Manama': '麦纳麦',
    'Muscat': '马斯喀特', 'Amman': '安曼', 'Beirut': '贝鲁特',
    'Damascus': '大马士革', 'Tel Aviv': '特拉维夫', 'Jerusalem': '耶路撒冷',
    'Haifa': '海法', 'Cairo': '开罗', 'Alexandria': '亚历山大',
    'Casablanca': '卡萨布兰卡', 'Rabat': '拉巴特', 'Tunis': '突尼斯市',
    'Algiers': '阿尔及尔', 'Tripoli': '的黎波里', 'Khartoum': '喀土穆',
    'Addis Ababa': '亚的斯亚贝巴', 'Nairobi': '内罗毕', 'Mombasa': '蒙巴萨',
    'Lagos': '拉各斯', 'Abuja': '阿布贾', 'Accra': '阿克拉', 'Dakar': '达喀尔',
    'Johannesburg': '约翰内斯堡', 'Cape Town': '开普敦', 'Durban': '德班',
    'Pretoria': '比勒陀利亚', 'Harare': '哈拉雷', 'Luanda': '罗安达',
    'Kinshasa': '金沙萨', 'Dar es Salaam': '达累斯萨拉姆', 'Kampala': '坎帕拉',
    'Kigali': '基加利', 'Sydney': '悉尼', 'Melbourne': '墨尔本',
    'Brisbane': '布里斯班', 'Perth': '珀斯', 'Adelaide': '阿德莱德',
    'Canberra': '堪培拉', 'Auckland': '奥克兰', 'Wellington': '惠灵顿',
    'Christchurch': '基督城', 'Sao Paulo': '圣保罗', 'Rio de Janeiro': '里约热内卢',
    'Brasilia': '巴西利亚', 'Belo Horizonte': '贝洛奥里藏特',
    'Porto Alegre': '阿雷格里港', 'Curitiba': '库里蒂巴',
    'Buenos Aires': '布宜诺斯艾利斯', 'Cordoba': '科尔多瓦',
    'Santiago': '圣地亚哥', 'Valparaiso': '瓦尔帕莱索',
    'Lima': '利马', 'Bogota': '波哥大', 'Medellin': '麦德林',
    'Quito': '基多', 'Guayaquil': '瓜亚基尔', 'Caracas': '加拉加斯',
    'Montevideo': '蒙得维的亚', 'Asuncion': '亚松森', 'La Paz': '拉巴斯',
    'Mexico City': '墨西哥城', 'Guadalajara': '瓜达拉哈拉', 'Monterrey': '蒙特雷',
    'Queretaro': '克雷塔罗', 'Tijuana': '蒂华纳', 'Puebla': '普埃布拉',
    'Panama City': '巴拿马城', 'San Jose': '圣何塞', 'Guatemala City': '危地马拉城',
    'San Salvador': '圣萨尔瓦多', 'Tegucigalpa': '特古西加尔巴',
    'Managua': '马那瓜', 'Havana': '哈瓦那', 'Kingston': '金斯敦',
    'Santo Domingo': '圣多明各', 'Port-au-Prince': '太子港',
    'Moscow': '莫斯科', 'Saint Petersburg': '圣彼得堡', 'Novosibirsk': '新西伯利亚',
    'Yekaterinburg': '叶卡捷琳堡', 'Kazan': '喀山', 'Kyiv': '基辅',
    'Kharkiv': '哈尔科夫', 'Odesa': '敖德萨', 'Lviv': '利沃夫',
    'Istanbul': '伊斯坦布尔', 'Ankara': '安卡拉', 'Izmir': '伊兹密尔',
    'Bursa': '布尔萨', 'Antalya': '安塔利亚',
}

# 运营商 / 机房
ISP_ZH = {
    'Microsoft Corporation': '微软', 'Amazon.com': '亚马逊', 'Amazon Technologies Inc.': '亚马逊',
    'Google LLC': '谷歌', 'Google': '谷歌', 'Cloudflare, Inc.': 'Cloudflare',
    'Cloudflare': 'Cloudflare', 'DigitalOcean, LLC': 'DigitalOcean',
    'DigitalOcean': 'DigitalOcean', 'Hetzner Online GmbH': 'Hetzner',
    'OVH SAS': 'OVH', 'OVH': 'OVH', 'Aliyun': '阿里云', 'Alibaba': '阿里巴巴',
    'Tencent': '腾讯', 'Huawei Cloud': '华为云', 'Huawei': '华为',
    'China Telecom': '中国电信', 'China Unicom': '中国联通', 'China Mobile': '中国移动',
    'China Education and Research Network': '中国教育网',
    'Linode, LLC': 'Linode', 'Linode': 'Linode', 'Vultr': 'Vultr',
    'The Constant Company, LLC': 'Vultr', 'Contabo GmbH': 'Contabo',
    'Akamai Technologies': 'Akamai', 'Akamai': 'Akamai',
    'Fastly, Inc.': 'Fastly', 'Fastly': 'Fastly', 'Leaseweb': 'Leaseweb',
    'M247': 'M247', 'Datacamp Limited': 'Datacamp', 'Zenlayer': 'Zenlayer',
    'Oracle Corporation': '甲骨文', 'Oracle': '甲骨文', 'Cogent': 'Cogent',
    'NTT': 'NTT', 'KDDI': 'KDDI', 'SoftBank': '软银', 'SK Broadband': 'SK宽带',
    'KT Corporation': '韩国电信', 'LG U+': 'LG U+', 'Choopa, LLC': 'Choopa',
    'ColoCrossing': 'ColoCrossing', 'Psychz Networks': 'Psychz',
    'Hostinger': 'Hostinger', 'GoDaddy': 'GoDaddy', 'Namecheap': 'Namecheap',
    'Censys': 'Censys', 'Shodan': 'Shodan', 'Scanners': '扫描器',
    'University of Michigan': '密歇根大学', 'Stanford University': '斯坦福大学',
    'Massachusetts Institute of Technology': '麻省理工',
}


def tr_country(name):
    """国家名转中文；未收录的英文名返回空串"""
    if not name:
        return ''
    if has_cjk(name):
        return name
    return COUNTRY_ZH.get(name.strip(), '')


def tr_part(name, table):
    """通用分段翻译：中文透传，英文查表，未知返回空"""
    if not name or name == '0':
        return ''
    if has_cjk(name):
        return name
    v = table.get(name.strip())
    if v:
        return v
    # 带后缀的运营商/机构，尝试前缀匹配
    n = name.strip()
    for k, zh in table.items():
        if len(k) >= 6 and n.lower().startswith(k.lower()):
            return zh
    return ''


def tr_region(parts, keep_isp=True):
    """把 [国家, 省, 市, ISP] 译成中文并用空格连接。

    中文原样保留；英文查表；查不到的英文段丢弃（宁可少一个词也不出现英文）。
    """
    country = tr_country(parts[0] if len(parts) > 0 else '')
    province = tr_part(parts[1] if len(parts) > 1 else '', SUBDIV_ZH)
    city = tr_part(parts[2] if len(parts) > 2 else '', CITY_ZH)
    isp = tr_part(parts[3] if len(parts) > 3 else '', ISP_ZH) if keep_isp else ''

    # 港澳台单列，避免一律归到「中国」
    if country == '中国' and province:
        for k, zh in (('香港', '中国香港'), ('澳门', '中国澳门'), ('台湾', '中国台湾')):
            if k in province:
                country, province = zh, province.replace(k, '').strip()
                if province in ('特别行政区', '省', '地区'):
                    province = ''
                break

    out = []
    for x in (country, province, city):
        if x and x not in out:
            out.append(x)
    # 省市同名/重复时去重
    text = ' '.join(out)
    if isp and isp not in text:
        text = (text + ' ' + isp).strip()
    return text.strip()
