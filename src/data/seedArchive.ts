export interface FamilySeal {
  sealHash: string;
  signedByPiUser: string;
  fromRelative: string;
  generationLabel: string;
  stampedAtIso: string;
  piPaid: string;
}

export interface RecipeVariation {
  id: string;
  author: string;
  note: string;
  createdAt: string;
}

export interface MemoryCard {
  id: string;
  prompt: string;
  author: string;
  story: string;
  createdAt: string;
}

export interface HeirloomRecipe {
  id: string;
  boxId: string;
  title: string;
  category: 'Sunday Table' | 'Holiday Classic' | 'Weeknight Rescue' | 'Sweet Keepsake';
  fromRelative: string;
  eraLabel: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  storySnippet: string;
  ingredients: string[];
  steps: string[];
  variations: RecipeVariation[];
  memories: MemoryCard[];
  seal?: FamilySeal;
  updatedAt: string;
}

export interface GuestLink {
  id: string;
  boxId: string;
  token: string;
  scope: 'view' | 'contribute';
  label: string;
  createdAt: string;
  active: boolean;
}

export interface FamilyBox {
  id: string;
  name: string;
  dedication: string;
  ownerPiUser: string;
  seasonEdition: 'Everyday Hearth' | 'Thanksgiving Table' | 'Christmas Keepsake' | 'Sunday Dinner';
  createdAt: string;
}

export interface GiftVoucher {
  code: string;
  sku: 'family_archive_pass' | 'heirloom_cookbook_pack';
  recipientName: string;
  piPaid: string;
  createdAt: string;
}

export interface HearthBoxState {
  boxes: FamilyBox[];
  activeBoxId: string;
  recipes: HeirloomRecipe[];
  guestLinks: GuestLink[];
  unlockedSkus: Array<'family_archive_pass' | 'heirloom_cookbook_pack'>;
  giftVouchers: GiftVoucher[];
}

export const ELDER_MEMORY_PROMPTS: string[] = [
  'Who first taught you how to make this dish?',
  'What is the tiny secret step you never write down?',
  'Which holiday or Sunday dinner is never complete without this?',
  'What does the kitchen smell like when this is almost ready?',
  'Who in the family always sneaks the first bite?',
];

export const SEED_ARCHIVE_STATE: HearthBoxState = {
  boxes: [
    {
      id: 'box-grandma-ruth',
      name: "Grandma Ruth's Kitchen",
      dedication: 'For every cousin who texted "Wait, how long did Grandma bake the cornbread?"',
      ownerPiUser: '@beejayy223',
      seasonEdition: 'Sunday Dinner',
      createdAt: '2026-12-20',
    },
  ],
  activeBoxId: 'box-grandma-ruth',
  recipes: [
    {
      id: 'rec-brown-butter-cornbread',
      boxId: 'box-grandma-ruth',
      title: 'Cast-Iron Brown-Butter Cornbread',
      category: 'Sunday Table',
      fromRelative: 'Grandma Ruth',
      eraLabel: '1978 Index Card',
      servings: 8,
      prepMinutes: 10,
      cookMinutes: 25,
      storySnippet: 'Rescued from the faded blue recipe card tucked behind the spice rack — always preheat the skillet with a spoon of butter.',
      ingredients: [
        '1 1/2 cups yellow cornmeal',
        '1 cup all-purpose flour',
        '1/3 cup light brown sugar',
        '1 tbsp baking powder',
        '1 tsp kosher salt',
        '1 1/4 cups buttermilk',
        '2 large eggs, room temperature',
        '6 tbsp unsalted butter, browned',
      ],
      steps: [
        'Place a 10-inch cast-iron skillet in the oven and preheat to 400°F so the pan gets sizzling hot.',
        'Brown 6 tbsp butter in a small saucepan over medium heat until nutty and amber, about 4 minutes. Let cool slightly.',
        'Whisk cornmeal, flour, brown sugar, baking powder, and salt in a large bowl.',
        'Stir in buttermilk, eggs, and the warm brown butter just until combined — do not overmix.',
        'Carefully pull the hot skillet from the oven, swirl in a dab of butter, pour the batter so it sizzles, and bake 22–25 minutes until golden.',
      ],
      variations: [
        {
          id: 'var-1',
          author: 'Auntie Denise',
          note: 'Add 2 tbsp honey to the butter when serving with collard greens.',
          createdAt: 'Dec 22, 2026',
        },
      ],
      memories: [
        {
          id: 'mem-1',
          prompt: 'What is the tiny secret step you never write down?',
          author: 'Grandma Ruth',
          story: 'If the batter does not hiss when it hits the cast iron, the crust will not crunch right!',
          createdAt: 'Dec 23, 2026',
        },
      ],
      seal: {
        sealHash: 'HB-SEAL-7F3A9C12-4B8E',
        signedByPiUser: '@beejayy223',
        fromRelative: 'Grandma Ruth',
        generationLabel: '3rd Generation Heirloom',
        stampedAtIso: '2026-12-24T18:10:00.000Z',
        piPaid: '8.89 PI',
      },
      updatedAt: 'Dec 24, 2026',
    },
    {
      id: 'rec-sunday-oxtail',
      boxId: 'box-grandma-ruth',
      title: 'Slow-Braised Sunday Oxtail Stew',
      category: 'Sunday Table',
      fromRelative: 'Uncle Marcus',
      eraLabel: 'Rescued Group Chat',
      servings: 6,
      prepMinutes: 25,
      cookMinutes: 150,
      storySnippet: 'Saved from the 2024 family WhatsApp thread before Uncle Marcus switched phones.',
      ingredients: [
        '3 lbs oxtail, trimmed and patted dry',
        '2 tbsp browning sauce',
        '1 tbsp allspice berries, crushed',
        '4 cloves garlic, smashed',
        '2 scallions, chopped',
        '1 scotch bonnet pepper, left whole',
        '2 cups beef broth',
        '1 can butter beans, drained',
      ],
      steps: [
        'Marinate oxtail overnight with browning, crushed allspice, garlic, scallions, thyme, salt, and black pepper.',
        'Sear oxtail pieces in a heavy Dutch oven over medium-high heat until deeply caramelized on all sides.',
        'Add beef broth and the whole scotch bonnet (do not burst it), cover tightly, and braise low for 2 hours 15 minutes until tender.',
        'Fold in butter beans during the final 15 minutes so the gravy turns silky and rich.',
      ],
      variations: [
        {
          id: 'var-2',
          author: 'Cousin Devon',
          note: 'Instant Pot version: 45 minutes high pressure + 15 minutes natural release.',
          createdAt: 'Dec 25, 2026',
        },
      ],
      memories: [],
      updatedAt: 'Dec 25, 2026',
    },
    {
      id: 'rec-sweet-potato-pie',
      boxId: 'box-grandma-ruth',
      title: 'Holiday Sweet Potato Pie',
      category: 'Holiday Classic',
      fromRelative: 'Auntie Denise',
      eraLabel: 'Thanksgiving 1994',
      servings: 8,
      prepMinutes: 20,
      cookMinutes: 55,
      storySnippet: 'Roast the sweet potatoes whole in their skins — never boil them or the filling gets watery.',
      ingredients: [
        '2 lbs Beauregard sweet potatoes, roasted',
        '1/2 cup unsalted butter, softened',
        '1 cup packed dark brown sugar',
        '1/2 cup evaporated milk',
        '2 large eggs',
        '1 tsp ground cinnamon',
        '1/2 tsp freshly grated nutmeg',
        '1 tbsp pure vanilla extract',
      ],
      steps: [
        'Roast whole sweet potatoes at 400°F for 50 minutes until completely soft, then peel and mash while warm.',
        'Beat warm mashed sweet potatoes with softened butter until smooth and string-free.',
        'Whisk in brown sugar, evaporated milk, eggs, cinnamon, nutmeg, and vanilla.',
        'Pour into a 9-inch deep-dish pie crust and bake at 350°F for 50–55 minutes until the center barely jiggles.',
      ],
      variations: [],
      memories: [
        {
          id: 'mem-2',
          prompt: 'Which holiday or Sunday dinner is never complete without this?',
          author: 'Auntie Denise',
          story: 'We bake three every Thanksgiving because one always disappears before dinner is even served.',
          createdAt: 'Dec 21, 2026',
        },
      ],
      updatedAt: 'Dec 21, 2026',
    },
    {
      id: 'rec-garlic-plantains',
      boxId: 'box-grandma-ruth',
      title: 'Caramelized Garlic-Herb Plantains',
      category: 'Weeknight Rescue',
      fromRelative: 'Cousin Tasha',
      eraLabel: 'Text Message Rescue',
      servings: 4,
      prepMinutes: 8,
      cookMinutes: 12,
      storySnippet: 'Wait until the peels have black leopard spots — that is when the edges caramelize.',
      ingredients: [
        '3 ripe yellow plantains with black spots',
        '2 tbsp avocado oil',
        '2-3 cloves garlic, thinly sliced',
        '1/2 tsp sea salt',
        '1 tbsp fresh cilantro, chopped',
      ],
      steps: [
        'Peel and slice ripe plantains diagonally into 1/2-inch coins.',
        'Pan-fry in shimmering oil over medium heat for 2–3 minutes per side until deep golden amber.',
        'Toss in sliced garlic for the final 45 seconds, drain on paper towel, and finish with sea salt and cilantro.',
      ],
      variations: [],
      memories: [],
      updatedAt: 'Dec 25, 2026',
    },
  ],
  guestLinks: [
    {
      id: 'gl-default-view',
      boxId: 'box-grandma-ruth',
      token: 'RUTH-VIEW-2026',
      scope: 'view',
      label: 'Family Group Chat (View & Cook)',
      createdAt: 'Dec 24, 2026',
      active: true,
    },
  ],
  unlockedSkus: [],
  giftVouchers: [],
};
