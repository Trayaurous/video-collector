export const TAG_GROUPS = [
  {
    "name": "创作与表达",
    "tags": [
      {
        "name": "摄影",
        "description": "拍摄、镜头、灯光与影像制作"
      },
      {
        "name": "设计",
        "description": "平面、界面、交互与视觉风格"
      },
      {
        "name": "影视",
        "description": "电影、剧集与影视创作"
      },
      {
        "name": "动画",
        "description": "动画、动效与三维影像"
      },
      {
        "name": "声音",
        "description": "音乐、声学、录音、音效与声音设计"
      },
      {
        "name": "写作",
        "description": "叙事、文字表达与写作方法"
      }
    ]
  },
  {
    "name": "科技与工具",
    "tags": [
      {
        "name": "编程",
        "description": "代码、开发、自动化、软件使用与制作"
      },
      {
        "name": "AI",
        "description": "模型、智能体、生成式工具与 AI 原理"
      },
      {
        "name": "数码",
        "description": "消费电子、电脑、手机与外设"
      },
      {
        "name": "工程",
        "description": "机械、电子、制造与技术系统"
      }
    ]
  },
  {
    "name": "文化与知识",
    "tags": [
      {
        "name": "游戏",
        "description": "游戏体验、机制、创作与相关文化"
      },
      {
        "name": "科学",
        "description": "自然科学、研究与基础原理"
      },
      {
        "name": "历史",
        "description": "历史事件、人物与技术演变"
      },
      {
        "name": "人文",
        "description": "文学、艺术、哲学与文化"
      },
      {
        "name": "社会",
        "description": "社会现象、公共议题与群体生活"
      },
      {
        "name": "商业",
        "description": "产品、企业、行业与商业模式"
      }
    ]
  },
  {
    "name": "生活与探索",
    "tags": [
      {
        "name": "汽车",
        "description": "车辆、驾驶与用车体验"
      },
      {
        "name": "建筑",
        "description": "建筑、空间、城市与居住环境"
      },
      {
        "name": "旅行",
        "description": "目的地、旅途与地方体验"
      },
      {
        "name": "自然",
        "description": "生态、动物、植物与自然风光"
      },
      {
        "name": "美食",
        "description": "烹饪、食物与饮食文化"
      },
      {
        "name": "运动",
        "description": "运动项目、训练与户外活动"
      },
      {
        "name": "健康",
        "description": "身心健康与生活习惯"
      },
      {
        "name": "生活",
        "description": "家居、日常经验与个人生活"
      }
    ]
  },
  {
    "name": "内容形式",
    "tags": [
      {
        "name": "评测",
        "description": "产品比较、试用与体验判断"
      },
      {
        "name": "科普",
        "description": "面向非专业观众解释知识与原理"
      },
      {
        "name": "教程",
        "description": "可以跟随操作的方法与步骤"
      },
      {
        "name": "解析",
        "description": "对作品、案例或机制进行分析"
      },
      {
        "name": "作品",
        "description": "以欣赏完成的创作为主"
      },
      {
        "name": "访谈",
        "description": "以对谈与人物经历为主"
      },
      {
        "name": "记录",
        "description": "以真实过程、现场或生活记录为主"
      },
      {
        "name": "故事",
        "description": "以虚构内容或幻想情节为主"
      }
    ]
  }
];
export const TAG_ALIASES = {
  "ai编程": "编程",
  "AI编程": "编程",
  "视觉设计": "设计",
  "泛数码": "数码",
  "开发": "编程",
  "ai": "AI",
  "人工智能": "AI",
  "音乐": "声音",
  "软件": "编程"
};
export const PRESET_TAGS = TAG_GROUPS.flatMap(group => group.tags.map(tag => tag.name));
export function normalizeTags(tags) {
  return [...new Set(tags.map(tag => {
    if (typeof tag !== 'string') return tag;
    const text = tag.trim(); return TAG_ALIASES[text] || text;
  }).filter(tag => tag !== ''))];
}
export function normalizeDocumentTags(doc) {
  return { ...doc, items: doc.items.map(item => ({ ...item, tags: normalizeTags(item.tags) })) };
}
