let achievementIcons = {
    clicks: 'fa-mouse-pointer',
    level: 'fa-trophy',
    bonuses_owned: 'fa-coins',
    virt_owned: 'fa-gem',
    items_purchased: 'fa-shopping-cart',
    default: 'fa-star'
};

let itemIconMap = {
    'Авто-кликер': 'fa-robot',
    'Множитель крит. шанса': 'fa-percentage',
    'Множитель крит. урона': 'fa-bolt',
    'Шанс выпадения VIRT': 'fa-gem',
    'VIP статус (1 день)': 'fa-crown',
    'default': 'fa-star'
};

let shopItems = [];
let vipShopItems = [];
let eliteTags = [];
let achievements = [];
let cosmeticItems = [];
let skillTree = [];
let soulShopItems = [];
let avatars = [];
let blackMarketItemPool = {};

// Add veteran frame to cosmetic items for proper inventory display
cosmeticItems.push({
    id: 1000,
    name: "Рамка Ветерана",
    description: "Награда за достижение 100 уровня. Можно снять и надеть снова.",
    price: 0,
    currency: "VIRT",
    type: "cosmetic",
    cosmeticType: "frame",
    cosmeticId: "frame-veteran",
    rarity: "legendary",
    icon: "fa-medal",
    effect: "cosmetic"
});

// Add pioneer frame for early adopters
cosmeticItems.push({
    id: 1001,
    name: "Рамка Первопроходца",
    description: "Эксклюзивная рамка для первопроходцев игры. Можно снять и надеть снова.",
    price: 0,
    currency: "VIRT",
    type: "cosmetic",
    cosmeticType: "frame",
    cosmeticId: "frame-pioneer",
    rarity: "epic",
    icon: "fa-compass",
    effect: "cosmetic"
});

vipShopItems.push({
    id: 1008,
    name: "Demon Wings",
    description: "A pair of menacing wings that signify your VIP status.",
    price: 500000,
    currency: "VIRT",
    type: "cosmetic",
    cosmeticType: "avatarAccessory",
    cosmeticId: "accessory-demon-wings",
    rarity: "legendary"
});

const platinumItems = [
    {
        id: 2000,
        name: "Nickname Style: Nebula",
        description: "Animate your nickname with a flowing cosmic nebula effect.",
        price: 1000000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "nickname",
        cosmeticId: "nebulaNickname"
    },
    {
        id: 2001,
        name: "Nickname Style: Inferno",
        description: "Set your nickname ablaze with a fiery animation.",
        price: 1000000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "nickname",
        cosmeticId: "infernoNickname"
    },
    {
        id: 2002,
        name: "Avatar Accessory: Angel Wings",
        description: "Bestow a divine presence upon your avatar with glowing angel wings.",
        price: 1500000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "avatarAccessory",
        cosmeticId: "accessory-angelWings"
    },
    // --- NEW EXCLUSIVE VIP PLATINUM ITEMS ---
    {
        id: 2003,
        name: "Nickname Style: Aurora",
        description: "Your nickname shimmers with the ethereal colors of the northern lights.",
        price: 1200000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "nickname",
        cosmeticId: "auroraNickname"
    },
    {
        id: 2004,
        name: "Nickname Style: Crystal",
        description: "Your nickname gleams with crystalline purity and refracts light beautifully.",
        price: 1100000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "nickname",
        cosmeticId: "crystalNickname"
    },
    {
        id: 2005,
        name: "Avatar Accessory: Demon Horns",
        description: "Wicked curved horns that show your dark side.",
        price: 1400000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "avatarAccessory",
        cosmeticId: "accessory-demon-horns"
    },
    {
        id: 2006,
        name: "Avatar Accessory: Halo",
        description: "A radiant golden halo that floats above your avatar.",
        price: 1300000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "avatarAccessory",
        cosmeticId: "accessory-halo"
    },
    {
        id: 2007,
        name: "Avatar Accessory: Cybernetic Eye",
        description: "A glowing cybernetic eye implant that scans your surroundings.",
        price: 1600000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "avatarAccessory",
        cosmeticId: "accessory-cyber-eye"
    },
    {
        id: 2008,
        name: "Background: Void Realm",
        description: "An infinite dark void with distant stars that respond to your clicks.",
        price: 2000000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "background",
        cosmeticId: "voidRealmBg"
    },
    {
        id: 2009,
        name: "Background: Golden Palace",
        description: "A magnificent golden palace interior with animated chandeliers.",
        price: 2500000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "background",
        cosmeticId: "goldenPalaceBg"
    },
    {
        id: 2010,
        name: "Background: Cyber City",
        description: "A futuristic cyberpunk cityscape with neon lights.",
        price: 2200000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "background",
        cosmeticId: "cyberCityBg"
    },
    {
        id: 2011,
        name: "Background: Sakura Garden",
        description: "A peaceful Japanese garden with falling cherry blossoms.",
        price: 1800000,
        currency: "VIRT",
        type: "vip_platinum",
        cosmeticType: "background",
        cosmeticId: "sakuraGardenBg"
    }
];
vipShopItems.push(...platinumItems);
