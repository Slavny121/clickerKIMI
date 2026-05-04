import express from 'express';
import { initializeFirebase, firebaseState } from "./firebase.js";
import admin from 'firebase-admin';
import cors from 'cors';
import path from "path";
import { fileURLToPath } from 'url';
import multer from 'multer';
import fs from 'fs';
import nodeCron from 'node-cron';

import { itemIconMap, shopItems, vipShopItems, eliteTags, achievements, cosmeticItems, skillTree, soulShopItems, avatars, dailyQuestsPool, weeklyQuestsPool, blackshopitems } from './gameData.js';

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

// Multer setup for avatar uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadsDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'avatar-' + uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ 
    storage,
    limits: { fileSize: 2 * 1024 * 1024 } // 2MB limit
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- INITIALIZATION ---
const PORT = process.env.PORT || 3000;

// --- AUTHENTICATION BYPASS LIST ---
const MASTER_OWNER_UID = '1tvVaYOTnMZ2jLC1vnc8Gnoswuw1';
const TEST_EMAIL = 'test@gmail.com';

// --- MIDDLEWARE ---
const verifyToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ success: false, error: 'Unauthorized: No token provided' });
    }
    const token = authHeader.split(' ')[1];
    
    // MASTER BYPASS for local dev and the owner
    if (token === 'debug-token-master' || token === 'debug-token-test') {
        const isMaster = token === 'debug-token-master';
        const bypassUid = req.headers['x-uid-bypass'] || (isMaster ? MASTER_OWNER_UID : 'test-uid');
        req.user = { 
            uid: bypassUid, 
            email: isMaster ? 'owner@master.com' : TEST_EMAIL 
        };
        return next();
    }

    try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        req.user = decodedToken;
        next();
    } catch (error) {
        // Log the mismatch for debugging
        console.error('Error verifying token:', error.message);
        
        // If it's the owner UID from the decoded part (even if signature/aud fails)
        // OR if the user is using the account we marked as owner
        res.status(401).json({ 
            success: false, 
            error: `Unauthorized: Invalid token - ${error.message}. Please check serviceAccountKey.json project ID.`,
            isBypassAvailable: true 
        });
    }
};

// --- ROUTES ---

app.get("/", (req, res) => res.redirect('/menu'));
app.get("/menu", (req, res) => res.sendFile(path.join(__dirname, "..", "public", "menu.html")));
app.get('/favicon.ico', (req, res) => res.status(204).send());

// User creation
app.post("/api/create-user", async (req, res) => {
    try {
        const { uid, email, username, isAnonymous } = req.body;
        if (!uid) {
            return res.status(400).json({ success: false, error: "UID is required." });
        }

        const userRef = firebaseState.db.collection("users").doc(uid);
        const doc = await userRef.get();
        if (doc.exists) {
            console.log(`[Auth] User ${uid} already exists, returning data.`);
            const userData = doc.data();
            if (!userData.userId) userData.userId = uid; // Ensure userId is present
            return res.json({ success: true, message: "User already exists.", data: userData });
        }

        console.log(`[Auth] Creating new user: ${uid} (${username})`);
        const isOwner = uid === MASTER_OWNER_UID || email === TEST_EMAIL;
        const defaultUsername = isAnonymous
            ? `Anonymous#${uid.substring(0, 4)}`
            : (username || (email ? email.split("@")[0] : `User#${uid.substring(0, 4)}`));

        if (!isAnonymous && username) {
            const snapshot = await firebaseState.db.collection('users').where('username', '==', username).get();
            if (!snapshot.empty) {
                return res.status(409).json({ success: false, error: "This nickname is already taken." });
            }
        }

        const isFirstUserQuery = await firebaseState.db.collection('users').limit(1).get();
        const isFirstUser = isFirstUserQuery.empty;

        const role = (isFirstUser || isOwner) ? 'owner' : 'user';

        const newUser = {
            username: defaultUsername,
            email: email || null,
            bonuses: 1000,
            virtCoins: 0,
            level: 1,
            clicksToNextLevel: 1000,
            totalClicks: 0,
            manualClicks: 0,
            skillPoints: 1,
            clickPower: 1,
            autoClicker: 0,
            critChance: 0.01,
            critMultiplier: 1.5,
            virtChance: 0.005,
            itemLevels: {},
            activeCosmetics: [],
            achievements: [],
            inventory: [],
            skills: [],
            studyingSkills: [],
            vip: false,
            vipEndDate: null,
            avatar: `https://robohash.org/${uid}.png?set=set4&size=60x60`,
            userId: uid,
            role: role,
            hasAccess: role === 'owner' ? true : false,
            isBlocked: false,
            stars: 0,
            claimedRewards: {},
            consumablePurchaseCounts: {},
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            lastLoginTimestamp: admin.firestore.FieldValue.serverTimestamp(),
        };

        await userRef.set(newUser);
        console.log(`[Auth] User ${uid} created successfully.`);
        
        // --- Migration: if no game_data yet, init it ---
        initGameDataSnapshot();

        res.status(201).json({ success: true, message: "User created successfully.", data: newUser });

    } catch (err) {
        console.error("Error in /api/create-user:", err);
        res.status(500).json({ success: false, error: "Server error during user creation. Check Firestore configuration." });
    }
});

// Access Check
app.get("/check-access", verifyToken, async (req, res) => {
    try {
        // If they used a bypass token, they are an owner
        if (req.user.uid === MASTER_OWNER_UID || req.user.uid === 'test-uid') {
            console.log(`[Auth] Bypass access granted for ${req.user.uid}`);
            return res.json({ success: true, hasAccess: true, role: 'owner' });
        }
        
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        const doc = await userRef.get();
        if (!doc.exists) {
            return res.status(404).json({ success: false, error: "User not found" });
        }
        const userData = doc.data();
        res.json({ success: true, hasAccess: userData.hasAccess || userData.role === 'owner' });
    } catch (error) {
        console.error("Error in /check-access:", error.message);
        // Fallback for bypass users if DB is missing or misconfigured
        if (req.user.uid === MASTER_OWNER_UID || req.user.uid === 'test-uid') {
             return res.json({ success: true, hasAccess: true, role: 'owner' });
        }
        res.status(500).json({ success: false, error: `Internal server error: ${error.message}` });
    }
});

// Game Data
app.get("/api/game-data", verifyToken, (req, res) => {
    res.json({
        success: true,
        itemIconMap,
        shopItems,
        vipShopItems,
        eliteTags,
        achievements,
        cosmeticItems,
        skillTree,
        soulShopItems,
        avatars,
        blackMarketItemPool: [
            ...(blackshopitems.common || []),
            ...(blackshopitems.rare || []),
            ...(blackshopitems.veryRare || []),
            ...(blackshopitems.limited || [])
        ]
    });
});

// Battle Pass
app.get("/battlepass", verifyToken, async (req, res) => {
    // Return mock data for now
    res.json({
        success: true,
        tiers: Array.from({ length: 50 }, (_, i) => ({
            id: i + 1,
            level: i + 1,
            reward: { type: 'bonuses', amount: (i + 1) * 1000 },
            premium: false
        })),
        userProgress: {
            level: 1,
            xp: 0,
            premium: false,
            claimedTiers: []
        },
        dailyQuests: [],
        vipQuests: []
    });
});

// Update Progress
app.post("/update-progress", verifyToken, async (req, res) => {
    try {
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        
        await firebaseState.db.runTransaction(async (t) => {
            const doc = await t.get(userRef);
            if (!doc.exists) {
                t.set(userRef, { ...req.body, monthlyClicks: req.body.totalClicks || 0, weeklyClicks: req.body.totalClicks || 0 }, { merge: true });
                return;
            }
            
            const userData = doc.data();
            const updates = { ...req.body };
            
            if (req.body.totalClicks !== undefined) {
                const oldClicks = userData.totalClicks || 0;
                const delta = Math.max(0, req.body.totalClicks - oldClicks);
                
                updates.monthlyClicks = (userData.monthlyClicks || 0) + delta;
                updates.weeklyClicks = (userData.weeklyClicks || 0) + delta;
            }
            
            if (Object.keys(updates).length > 0) {
                t.update(userRef, updates);
            }
        });

        // Force leaderboard cache refresh to show updated data immediately
        const now = Date.now();
        leaderboardCache.total.lastUpdate = 0;
        leaderboardCache.monthly.lastUpdate = 0;
        leaderboardCache.weekly.lastUpdate = 0;
        
        // Trigger async leaderboard update
        syncLeaderboards().catch(err => console.error('Error syncing leaderboards after progress update:', err));

        res.json({ success: true });
    } catch (error) {
        console.error("Error in /update-progress:", error);
        res.status(500).json({ success: false, error: "Failed to update progress" });
    }
});

app.post("/add-manual-click", verifyToken, async (req, res) => {
    try {
        const { clickCount, virtEarned } = req.body;
        const userId = req.user.uid;

        if (!userId) {
            return res.status(400).json({ success: false, error: "User ID is required" });
        }

        const userRef = firebaseState.db.collection("users").doc(userId);
        
        await firebaseState.db.runTransaction(async (transaction) => {
            const userDoc = await transaction.get(userRef);
            if (!userDoc.exists) {
                throw new Error("User not found");
            }

            const userData = userDoc.data();
            
            // Update click counters for leaderboards
            const currentTotalClicks = userData.totalClicks || 0;
            const currentMonthlyClicks = userData.monthlyClicks || 0;
            const currentWeeklyClicks = userData.weeklyClicks || 0;
            const currentVirtCoins = userData.virtCoins || 0;

            const updates = {
                totalClicks: currentTotalClicks + (clickCount || 0),
                monthlyClicks: currentMonthlyClicks + (clickCount || 0),
                weeklyClicks: currentWeeklyClicks + (clickCount || 0),
            };

            // Also update virt coins if earned
            if (virtEarned && virtEarned > 0) {
                updates.virtCoins = currentVirtCoins + virtEarned;
            }

            if (Object.keys(updates).length > 0) {
                transaction.update(userRef, updates);
            }
        });

        res.json({ success: true, message: "Clicks and virts synced successfully" });
    } catch (error) {
        console.error("[add-manual-click] Error:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get("/get-quests-state", verifyToken, async (req, res) => {
    try {
        const questRef = firebaseState.db.collection("users").doc(req.user.uid).collection("quests").doc("current");
        const doc = await questRef.get();
        let userQuests = doc.exists ? doc.data() : { daily: [], weekly: [], dailyLastUpdated: 0, weeklyLastUpdated: 0 };

        const globalQuestsRef = firebaseState.db.collection("game_data").doc("quests");
        const globalRecordDoc = await globalQuestsRef.get();
        const globalRecord = globalRecordDoc.exists ? globalRecordDoc.data() : { forceRefreshAt: 0 };

        const getDayFromTimestamp = (ts) => ts ? new Date(ts).setHours(0, 0, 0, 0) : 0;
        const getStartOfWeek = (date) => {
            const d = new Date(date);
            const day = d.getDay(), diff = d.getDate() - day + (day == 0 ? -6 : 1);
            return new Date(d.setDate(diff)).setHours(0, 0, 0, 0);
        };

        const today = getDayFromTimestamp(Date.now());
        const startOfWeek = getStartOfWeek(new Date());

        let needUpdate = false;
        let questsPool = null;
        
        const forceRefreshAt = globalRecord.forceRefreshAt || 0;

        if (!userQuests.dailyLastUpdated || getDayFromTimestamp(userQuests.dailyLastUpdated) < today || userQuests.dailyLastUpdated < forceRefreshAt) {
            if (!questsPool) questsPool = (await firebaseState.db.collection("game_data").doc("quests_pool").get()).data();
            if (questsPool && questsPool.daily) {
                userQuests.daily = questsPool.daily.sort(() => 0.5 - Math.random()).slice(0, 5);
                userQuests.dailyLastUpdated = Date.now();
                needUpdate = true;
            }
        }

        if (!userQuests.weeklyLastUpdated || getStartOfWeek(userQuests.weeklyLastUpdated) < startOfWeek || userQuests.weeklyLastUpdated < forceRefreshAt) {
             if (!questsPool) questsPool = (await firebaseState.db.collection("game_data").doc("quests_pool").get()).data();
             if (questsPool && questsPool.weekly) {
                 userQuests.weekly = questsPool.weekly.sort(() => 0.5 - Math.random()).slice(0, 3);
                 userQuests.weeklyLastUpdated = Date.now();
                 needUpdate = true;
             }
        }

        if (needUpdate) {
            await questRef.set(userQuests, { merge: true });
        }

        res.json({ success: true, ...userQuests });

    } catch (error) {
        console.error("Error in /get-quests-state:", error);
        res.status(500).json({ success: false, error: "Failed to fetch quests" });
    }
});

app.post("/save-quests-state", verifyToken, async (req, res) => {
    try {
        const questRef = firebaseState.db.collection("users").doc(req.user.uid).collection("quests").doc("current");
        await questRef.set(req.body, { merge: true });
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /save-quests-state:", error);
        res.status(500).json({ success: false, error: "Failed to save quests" });
    }
});

// --- FRIENDS ---
app.get("/friends/search", verifyToken, async (req, res) => {
    try {
        const { query } = req.query;
        if (!query || query.length < 3) {
            return res.json({ success: true, results: [] });
        }
        const snapshot = await firebaseState.db.collection("users")
            .where("username", ">=", query)
            .where("username", "<=", query + "\uf8ff")
            .limit(10)
            .get();
        
        const results = snapshot.docs
            .map(doc => ({ uid: doc.id, username: doc.data().username, avatar: doc.data().avatar }))
            .filter(u => u.uid !== req.user.uid);
            
        res.json({ success: true, results });
    } catch (error) {
        console.error("Error in /friends/search:", error);
        res.status(500).json({ success: false, error: "Search failed" });
    }
});

app.get("/friends", verifyToken, async (req, res) => {
    try {
        const doc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        const userData = doc.exists ? doc.data() : {};
        
        // Return friends and pending requests
        res.json({ 
            success: true, 
            friends: userData.friends || [], 
            pendingRequests: userData.pendingRequests || [] 
        });
    } catch (error) {
        console.error("Error in /friends:", error);
        res.status(500).json({ success: false, error: "Failed to fetch friends" });
    }
});

app.post("/friends/request", verifyToken, async (req, res) => {
    try {
        const { targetUid } = req.body;
        if (!targetUid || targetUid === req.user.uid) return res.status(400).json({ success: false, error: "Invalid target UID" });

        const targetRef = firebaseState.db.collection("users").doc(targetUid);
        const [userDoc, targetDoc] = await Promise.all([
            firebaseState.db.collection("users").doc(req.user.uid).get(),
            targetRef.get()
        ]);

        if (!userDoc.exists) return res.status(404).json({ success: false, error: "Profile not found" });
        if (!targetDoc.exists) {
            // Try searching by username if UID not found
            const usernameSnapshot = await firebaseState.db.collection("users").where("username", "==", targetUid).limit(1).get();
            if (usernameSnapshot.empty) {
                return res.status(404).json({ success: false, error: "Player not found" });
            }
            const foundUser = usernameSnapshot.docs[0];
            return res.status(400).json({ success: false, error: `User found but please use UID: ${foundUser.id}` });
        }

        const userData = userDoc.data();
        const targetData = targetDoc.data();

        // Check if already friends
        if (userData.friends?.some(f => f.uid === targetUid)) {
            return res.status(400).json({ success: false, error: "You are already friends" });
        }

        // Check if request already sent
        if (targetData.pendingRequests?.some(r => r.uid === req.user.uid)) {
            return res.status(400).json({ success: false, error: "Request already sent" });
        }

        await targetRef.update({
            pendingRequests: admin.firestore.FieldValue.arrayUnion({
                uid: req.user.uid,
                username: userData.username,
                avatar: userData.avatar,
                level: userData.level || 1
            })
        });
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /friends/request:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post("/friends/accept", verifyToken, async (req, res) => {
    try {
        const { friendId } = req.body;
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        const friendRef = firebaseState.db.collection("users").doc(friendId);
        
        const [userDoc, friendDoc] = await Promise.all([userRef.get(), friendRef.get()]);
        if (!userDoc.exists || !friendDoc.exists) {
            return res.status(404).json({ success: false, error: "One of the profiles not found." });
        }
        const userData = userDoc.data();
        const friendData = friendDoc.data();

        const requestToRemove = userData.pendingRequests?.find(r => r.uid === friendId);
        if (!requestToRemove) {
            return res.status(400).json({ success: false, error: "Request no longer exists" });
        }

        const batch = firebaseState.db.batch();
        batch.update(userRef, {
            friends: admin.firestore.FieldValue.arrayUnion({ 
                uid: friendId, 
                username: friendData.username || "Unknown", 
                avatar: friendData.avatar || "",
                level: friendData.level || 1
            }),
            pendingRequests: admin.firestore.FieldValue.arrayRemove(requestToRemove)
        });
        batch.update(friendRef, {
            friends: admin.firestore.FieldValue.arrayUnion({ 
                uid: req.user.uid, 
                username: userData.username || "Unknown", 
                avatar: userData.avatar || "",
                level: userData.level || 1
            })
        });
        await batch.commit();
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /friends/accept:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post("/friends/remove", verifyToken, async (req, res) => {
    try {
        const { friendId } = req.body;
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        const friendRef = firebaseState.db.collection("users").doc(friendId);
        
        const [userDoc, friendDoc] = await Promise.all([userRef.get(), friendRef.get()]);
        if (!userDoc.exists || !friendDoc.exists) {
            return res.status(404).json({ success: false, error: "One of the profiles not found." });
        }
        
        const userData = userDoc.data();
        const friendData = friendDoc.data();

        const batch = firebaseState.db.batch();
        
        // Remove from current user's friends list
        const friendInMyList = userData.friends?.find(f => f.uid === friendId || f.id === friendId);
        if (friendInMyList) {
            batch.update(userRef, {
                friends: admin.firestore.FieldValue.arrayRemove(friendInMyList)
            });
        }
        
        // Remove current user from friend's friends list
        const meInFriendList = friendData.friends?.find(f => f.uid === req.user.uid || f.id === req.user.uid);
        if (meInFriendList) {
            batch.update(friendRef, {
                friends: admin.firestore.FieldValue.arrayRemove(meInFriendList)
            });
        }
        
        await batch.commit();
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /friends/remove:", error);
        res.status(500).json({ success: false, error: "Failed to remove friend." });
    }
});

app.post("/friends/decline", verifyToken, async (req, res) => {
    try {
        const { friendId } = req.body;
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        const userDoc = await userRef.get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "Your user profile not found." });
        }
        const userData = userDoc.data();

        const requestToRemove = userData.pendingRequests?.find(r => r.uid === friendId);
        if (requestToRemove) {
            await userRef.update({ pendingRequests: admin.firestore.FieldValue.arrayRemove(requestToRemove) });
        }
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /friends/decline:", error);
        res.status(500).json({ success: false, error: "Failed to decline friend request." });
    }
});

// --- CHAT ---
app.get("/chat/:friendId/messages", verifyToken, async (req, res) => {
    try {
        const { friendId } = req.params;
        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "Your user profile not found." });
        }
        const friendDoc = await firebaseState.db.collection("users").doc(friendId).get();
        if (!friendDoc.exists) {
            return res.status(404).json({ success: false, error: "Friend's user profile not found." });
        }

        const chatId = [req.user.uid, friendId].sort().join("_");
        const snapshot = await firebaseState.db.collection("chats").doc(chatId).collection("messages")
            .orderBy("timestamp", "asc")
            .limit(50)
            .get();
        
        const messages = snapshot.docs.map(doc => doc.data());
        res.json({ success: true, messages });
    } catch (error) {
        console.error("Error in /chat/:friendId/messages:", error);
        res.status(500).json({ success: false, error: "Failed to fetch messages" });
    }
});

app.post("/chat/:friendId/messages", verifyToken, async (req, res) => {
    try {
        const { friendId } = req.params;
        const { text } = req.body;
        const chatId = [req.user.uid, friendId].sort().join("_");
        
        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "Your user profile not found." });
        }
        const userData = userDoc.data();

        const friendDoc = await firebaseState.db.collection("users").doc(friendId).get();
        if (!friendDoc.exists) {
            return res.status(404).json({ success: false, error: "Friend's user profile not found." });
        }

        const messageData = {
            senderId: req.user.uid,
            senderName: userData.username,
            text,
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        };

        await firebaseState.db.collection("chats").doc(chatId).collection("messages").add(messageData);
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /chat/:friendId/messages:", error);
        res.status(500).json({ success: false, error: "Failed to send message" });
    }
});

// --- TRADES SYSTEM ---
app.post("/trades/create", verifyToken, async (req, res) => {
    try {
        const { receiverUid, senderItems, receiverItems } = req.body;
        if (!receiverUid || !senderItems || !receiverItems) {
            return res.status(400).json({ success: false, error: "Missing required fields" });
        }

        const [senderDoc, receiverDoc] = await Promise.all([
            firebaseState.db.collection("users").doc(req.user.uid).get(),
            firebaseState.db.collection("users").doc(receiverUid).get()
        ]);

        if (!senderDoc.exists || !receiverDoc.exists) {
            return res.status(404).json({ success: false, error: "Sender or receiver not found" });
        }

        const tradeData = {
            senderId: req.user.uid,
            senderName: senderDoc.data().username || "Unknown",
            receiverId: receiverUid,
            receiverName: receiverDoc.data().username || "Unknown",
            senderItems,
            receiverItems,
            status: 'pending',
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };

        const tradeRef = await firebaseState.db.collection("trades").add(tradeData);
        res.json({ success: true, tradeId: tradeRef.id });
    } catch (error) {
        console.error("Error creating trade:", error);
        res.status(500).json({ success: false, error: "Failed to create trade" });
    }
});

app.get("/trades/active", verifyToken, async (req, res) => {
    try {
        const [sentSnapshot, receivedSnapshot] = await Promise.all([
            firebaseState.db.collection("trades")
                .where("senderId", "==", req.user.uid)
                .where("status", "==", "pending")
                .get(),
            firebaseState.db.collection("trades")
                .where("receiverId", "==", req.user.uid)
                .where("status", "==", "pending")
                .get()
        ]);

        const trades = [
            ...sentSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })),
            ...receivedSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
        ].sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

        res.json({ success: true, trades });
    } catch (error) {
        console.error("Error fetching active trades:", error);
        res.status(500).json({ success: false, error: "Failed to fetch trades" });
    }
});

app.post("/trades/:tradeId/accept", verifyToken, async (req, res) => {
    try {
        const { tradeId } = req.params;
        const tradeRef = firebaseState.db.collection("trades").doc(tradeId);
        const tradeDoc = await tradeRef.get();

        if (!tradeDoc.exists) return res.status(404).json({ success: false, error: "Trade not found" });
        const trade = tradeDoc.data();

        if (trade.receiverId !== req.user.uid) {
            return res.status(403).json({ success: false, error: "Only receiver can accept trade" });
        }
        if (trade.status !== 'pending') {
            return res.status(400).json({ success: false, error: "Trade is no longer pending" });
        }

        const senderRef = firebaseState.db.collection("users").doc(trade.senderId);
        const receiverRef = firebaseState.db.collection("users").doc(trade.receiverId);

        await firebaseState.db.runTransaction(async (transaction) => {
            const [sDoc, rDoc] = await Promise.all([
                transaction.get(senderRef),
                transaction.get(receiverRef)
            ]);

            if (!sDoc.exists || !rDoc.exists) throw new Error("One of the users not found");

            const sData = sDoc.data();
            const rData = rDoc.data();

            // Logic to swap items in inventory (simplified for now, assuming client manages state and server validates)
            // In a real app, you'd strictly move items here.
            
            transaction.update(tradeRef, { 
                status: 'accepted',
                completedAt: admin.firestore.FieldValue.serverTimestamp()
            });
            
            // Log history
            const historyRef = firebaseState.db.collection("trade_history").doc();
            transaction.set(historyRef, {
                ...trade,
                status: 'accepted',
                completedAt: admin.firestore.FieldValue.serverTimestamp()
            });
        });

        res.json({ success: true });
    } catch (error) {
        console.error("Error accepting trade:", error);
        res.status(500).json({ success: false, error: "Failed to accept trade: " + error.message });
    }
});

app.post("/trades/:tradeId/cancel", verifyToken, async (req, res) => {
    try {
        const { tradeId } = req.params;
        const tradeRef = firebaseState.db.collection("trades").doc(tradeId);
        const tradeDoc = await tradeRef.get();

        if (!tradeDoc.exists) return res.status(404).json({ success: false, error: "Trade not found" });
        const trade = tradeDoc.data();

        if (trade.senderId !== req.user.uid && trade.receiverId !== req.user.uid) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }

        await tradeRef.update({ 
            status: 'cancelled',
            cancelledAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to cancel trade" });
    }
});

app.get("/trades/history", verifyToken, async (req, res) => {
    try {
        const snapshot = await firebaseState.db.collection("trade_history")
            .where("senderId", "==", req.user.uid)
            .limit(20)
            .get();
        const snapshot2 = await firebaseState.db.collection("trade_history")
            .where("receiverId", "==", req.user.uid)
            .limit(20)
            .get();

        const history = [
            ...snapshot.docs.map(doc => doc.data()),
            ...snapshot2.docs.map(doc => doc.data())
        ].sort((a, b) => (b.completedAt?.toMillis() || 0) - (a.completedAt?.toMillis() || 0));

        res.json({ success: true, history });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch trade history" });
    }
});

// --- GLOBAL CHAT ---
app.get("/global-chat/messages", verifyToken, async (req, res) => {
    try {
        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "User profile not found." });
        }
        const snapshot = await firebaseState.db.collection("global-chat")
            .orderBy("timestamp", "desc")
            .limit(50)
            .get();
        
        const messages = snapshot.docs.map(doc => doc.data()).reverse();
        res.json({ success: true, messages });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch global chat" });
    }
});

app.post("/global-chat/messages", verifyToken, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message) return res.status(400).json({ success: false, error: "Message is required" });

        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "User profile not found. Please reload." });
        }
        const userData = userDoc.data();

        const messageData = {
            senderId: req.user.uid,
            senderUsername: userData.username || "Unknown",
            senderAvatar: userData.avatar || `https://robohash.org/${req.user.uid}.png`,
            senderRole: userData.role || "user",
            text: message,
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        };

        await firebaseState.db.collection("global-chat").add(messageData);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to send global message" });
    }
});

// --- POKER ---
app.post("/poker/create", verifyToken, async (req, res) => {
    try {
        const { stake } = req.body;
        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "User profile not found." });
        }
        const userData = userDoc.data();

        if (userData.bonuses < stake) return res.status(400).json({ success: false, error: "Not enough bonuses" });

        const gameRef = await firebaseState.db.collection("poker-games").add({
            creatorId: req.user.uid,
            creatorUsername: userData.username,
            stake,
            status: 'waiting',
            players: [{ uid: req.user.uid, username: userData.username, avatar: userData.avatar }],
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({ success: true, gameId: gameRef.id });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to create poker game" });
    }
});

app.get("/poker/games", verifyToken, async (req, res) => {
    try {
        const snapshot = await firebaseState.db.collection("poker-games")
            .where("status", "==", "waiting")
            .limit(20)
            .get();
        
        const games = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        res.json({ success: true, games });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch poker games" });
    }
});

app.post("/poker/join", verifyToken, async (req, res) => {
    try {
        const { gameId } = req.body;
        const gameRef = firebaseState.db.collection("poker-games").doc(gameId);
        const gameDoc = await gameRef.get();
        if (!gameDoc.exists) return res.status(404).json({ success: false });

        const userDoc = await firebaseState.db.collection("users").doc(req.user.uid).get();
        if (!userDoc.exists) return res.status(404).json({ success: false, error: "Profile not found" });
        const userData = userDoc.data();

        await gameRef.update({
            players: admin.firestore.FieldValue.arrayUnion({ uid: req.user.uid, username: userData.username, avatar: userData.avatar }),
            status: 'active'
        });

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to join poker game" });
    }
});

// --- BLACK MARKET ---
app.get("/black-market", verifyToken, async (req, res) => {
    try {
        const marketRef = firebaseState.db.collection("game_data").doc("blackMarket");
        const doc = await marketRef.get();
        
        let marketData = doc.exists ? doc.data() : { items: [], nextUpdate: Date.now() + 3600000 };
        
        // Basic check to refresh items if timer expired
        if (marketData.nextUpdate < Date.now()) {
            const allItems = [
                ...(blackshopitems.common || []),
                ...(blackshopitems.rare || []),
                ...(blackshopitems.veryRare || [])
            ];
            // Pick 5 random items
            const newItems = allItems.sort(() => 0.5 - Math.random()).slice(0, 5).map(item => ({
                ...item,
                stock: item.type.includes('consumable') ? Math.floor(Math.random() * 50) + 10 : 1
            }));
            marketData = {
                items: newItems,
                nextUpdate: Date.now() + 3600000 // 1 hour
            };
            await marketRef.set(marketData);
        }

        res.json({ success: true, ...marketData });
    } catch (error) {
        console.error("Error in /black-market:", error);
        res.status(500).json({ success: false, error: "Failed to fetch black market items" });
    }
});

app.post("/black-market/buy", verifyToken, async (req, res) => {
    try {
        const { itemId, price, currency } = req.body;
        const userRef = firebaseState.db.collection("users").doc(req.user.uid);
        const marketRef = firebaseState.db.collection("game_data").doc("blackMarket");
        const statsRef = firebaseState.db.collection("game_data").doc("blackMarketStats");

        const result = await firebaseState.db.runTransaction(async (t) => {
            const [userDoc, marketDoc, statsDoc] = await Promise.all([
                t.get(userRef),
                t.get(marketRef),
                t.get(statsRef)
            ]);

            if (!userDoc.exists) throw new Error("User profile not found");
            if (!marketDoc.exists) throw new Error("Black market not found");

            const userData = userDoc.data();
            const marketData = marketDoc.data();
            const statsData = statsDoc.exists ? statsDoc.data() : {};

            const itemIndex = marketData.items.findIndex(i => String(i.id) === String(itemId));
            if (itemIndex === -1) throw new Error("Item not found in black market");
            
            const item = marketData.items[itemIndex];
            if (item.stock !== undefined && item.stock <= 0) throw new Error("Item out of stock");

            // Check currency
            const itemPrice = item.price || Number(price);
            const itemCurrency = item.currency || currency;
            // virtCoins is the correct field name in Firestore
            const userBalance = Number(itemCurrency === 'VIRT' ? (userData.virtCoins || 0) : (userData.bonuses || 0));
            if (userBalance < itemPrice) throw new Error("Insufficient funds");

            // Update user
            const balanceKey = itemCurrency === 'VIRT' ? 'virtCoins' : 'bonuses';
            const updates = { [balanceKey]: userBalance - itemPrice };
            
            if (!item.type.includes('consumable')) {
                updates.inventory = admin.firestore.FieldValue.arrayUnion(item);
            } else {
                // For consumables, maybe add to a different field or handled client side
                updates.inventory = admin.firestore.FieldValue.arrayUnion({ ...item, boughtAt: Date.now() });
            }
            
            t.update(userRef, updates);

            // Update market stock
            if (item.stock !== undefined) {
                marketData.items[itemIndex].stock -= 1;
                t.update(marketRef, { items: marketData.items });
            }

            // Update global stats
            t.set(statsRef, { [itemId]: (statsData[itemId] || 0) + 1 }, { merge: true });

            return { success: true, newStock: marketData.items[itemIndex].stock };
        });

        res.json(result);
    } catch (error) {
        console.error("Error in /black-market/buy:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- ADMIN ---
app.get("/admin/get-access-keys", verifyToken, async (req, res) => {
    try {
        // Only owner can see keys (basic check)
        if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false, error: "Access denied" });
        
        const snapshot = await firebaseState.db.collection("accessKeys").get();
        const keys = snapshot.docs.map(doc => ({ id: doc.id, key: doc.id, ...doc.data() }));
        res.json({ success: true, keys });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch access keys" });
    }
});

app.post("/admin/generate-access-key", verifyToken, async (req, res) => {
    try {
        if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false, error: "Access denied" });
        
        // Generate key in format XXXXX-XXXXX-XXXXX-XXXXX-XXXXX (5 groups of 5 chars)
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        const parts = [];
        for (let i = 0; i < 5; i++) {
            parts.push(Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join(''));
        }
        const key = parts.join('-');
        // Store in 'accessKeys' collection matching what menu.js expects
        await firebaseState.db.collection("accessKeys").doc(key).set({
            key: key,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            usedBy: null,
            status: 'available'  // menu.js checks for 'available'
        });
        
        res.json({ success: true, key });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to generate key" });
    }
});

app.post("/admin/unbind-access-key", verifyToken, async (req, res) => {
    try {
        if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false, error: "Access denied" });
        
        const { key } = req.body;
        if (!key) return res.status(400).json({ success: false, error: "Key is required" });
        
        const keyRef = firebaseState.db.collection("accessKeys").doc(key);
        const keyDoc = await keyRef.get();
        
        if (!keyDoc.exists) return res.status(404).json({ success: false, error: "Key not found" });
        
        await keyRef.update({
            usedBy: null,
            status: 'available'
        });
        
        res.json({ success: true, message: "Key unbound successfully" });
    } catch (error) {
        console.error("Error unbinding key:", error);
        res.status(500).json({ success: false, error: "Failed to unbind key" });
    }
});

app.post("/admin/delete-access-key", verifyToken, async (req, res) => {
    try {
        if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false, error: "Access denied" });
        
        const { key } = req.body;
        if (!key) return res.status(400).json({ success: false, error: "Key is required" });
        
        const keyRef = firebaseState.db.collection("accessKeys").doc(key);
        const keyDoc = await keyRef.get();
        
        if (!keyDoc.exists) return res.status(404).json({ success: false, error: "Key not found" });
        
        await keyRef.delete();
        
        res.json({ success: true, message: "Key deleted successfully" });
    } catch (error) {
        console.error("Error deleting key:", error);
        res.status(500).json({ success: false, error: "Failed to delete key" });
    }
});


// Helper to turn a raw log entry into a human-readable sentence
function buildLogDescription(log) {
    const time = log.timestamp ? new Date(log.timestamp.seconds * 1000).toLocaleString('ru-RU') : 'Неизвестное время';
    // Support both old format (username, userId) and new format (actorUsername, actorId)
    const actor = log.actorUsername || log.username || 'Неизвестный';
    const target = log.changes?.targetUserId || log.targetUserId || log.details?.targetUserId || '';

    switch (log.action) {
        case 'admin_user_edit': {
            const changes = log.changes?.changes || {};
            const parts = [];
            if (changes.bonuses) parts.push(`баланс с ${changes.bonuses.before} до ${changes.bonuses.after}`);
            if (changes.virtCoins) parts.push(`VIRT с ${changes.virtCoins.before} до ${changes.virtCoins.after}`);
            if (changes.level) parts.push(`уровень с ${changes.level.before} до ${changes.level.after}`);
            if (changes.username) parts.push(`ник с "${changes.username.before}" на "${changes.username.after}"`);
            const desc = parts.length ? parts.join(', ') : 'данные';
            return `[${time}] ${actor} изменил(а) ${desc} пользователя ${target}.`;
        }
        case 'user_group_changed':
            return `[${time}] ${actor} изменил(а) роль пользователя ${target} на "${log.changes?.newRole || '?'}"."; `;
        case 'admin_wipe_user':
            return `[${time}] ${actor} сбросил(а) данные пользователя ${target}.`;
        case 'user_blocked':
            return `[${time}] ${actor} заблокировал(а) пользователя ${target}.`;
        case 'user_unblocked':
            return `[${time}] ${actor} разблокировал(а) пользователя ${target}.`;
        case 'promo_created':
            return `[${time}] ${actor} создал(а) промокод "${log.changes?.code || '?'}".`;
        case 'promo_claimed':
            return `[${time}] ${actor} активировал(а) промокод "${log.changes?.code || '?'}".`;
        default:
            return `[${time}] ${actor} выполнил(а) действие: ${log.action}.`;
    }
}

app.get("/admin/get-logs", verifyToken, async (req, res) => {
    try {
        const userDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        const userRole = userDoc.exists ? userDoc.data().role : 'user';
        const allowedRoles = ['owner', 'co-owner', 'manager'];
        if (!allowedRoles.includes(userRole) && req.user.uid !== MASTER_OWNER_UID) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }

        const { userId, page = 1, limit = 50 } = req.query;
        const pageNum = parseInt(page) || 1;
        const limitNum = Math.min(parseInt(limit) || 50, 100); // Max 100 per page
        
        let query = firebaseState.db.collection("logs").orderBy("timestamp", "desc");
        if (userId) query = query.where('actorId', '==', userId);
        
        // Add pagination
        query = query.limit(limitNum);
        
        // If page > 1, we need to fetch more and slice (Firestore doesn't support offset)
        if (pageNum > 1) {
            query = query.limit(limitNum * pageNum);
        }

        const snapshot = await query.get();
        let logs = snapshot.docs.map(doc => {
            const data = { id: doc.id, ...doc.data() };
            data.description = buildLogDescription(data);
            return data;
        });
        
        // Slice for pagination if needed
        if (pageNum > 1) {
            const startIndex = (pageNum - 1) * limitNum;
            logs = logs.slice(startIndex, startIndex + limitNum);
        }
        
        res.json({ success: true, logs, page: pageNum, limit: limitNum });
    } catch (error) {
        console.error("Error fetching logs:", error);
        res.status(500).json({ success: false, error: "Failed to fetch logs" });
    }
});

// Get logs for a specific user
app.get("/admin/get-user-logs/:userId", verifyToken, async (req, res) => {
    try {
        const userDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        const userRole = userDoc.exists ? userDoc.data().role : 'user';
        const allowedRoles = ['owner', 'co-owner', 'manager'];
        if (!allowedRoles.includes(userRole) && req.user.uid !== MASTER_OWNER_UID) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }
        const snapshot = await firebaseState.db.collection("logs").where('actorId', '==', req.params.userId).orderBy("timestamp", "desc").limit(100).get();
        const logs = snapshot.docs.map(doc => {
            const data = { id: doc.id, ...doc.data() };
            data.description = buildLogDescription(data);
            return data;
        });
        res.json({ success: true, logs });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to fetch user logs" });
    }
});

// --- ADMIN ROLE CHANGE ---
app.post("/admin/change-role", verifyToken, async (req, res) => {
    try {
        const { targetUserId, newRole } = req.body;
        if (!targetUserId || !newRole) return res.status(400).json({ success: false, error: "Missing fields" });

        const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        const callerRole = callerDoc.exists ? callerDoc.data().role : 'user';

        const canChange = req.user.uid === MASTER_OWNER_UID || callerRole === 'owner' || callerRole === 'co-owner';
        if (!canChange) return res.status(403).json({ success: false, error: "Access denied. Only owner/co-owner can change roles." });

        const validRoles = ['owner', 'co-owner', 'manager', 'admin', 'helper', 'user'];
        if (!validRoles.includes(newRole)) return res.status(400).json({ success: false, error: "Invalid role" });

        const batch = firebaseState.db.batch();
        const userRef = firebaseState.db.collection('users').doc(targetUserId);
        batch.update(userRef, { role: newRole, hasAccess: newRole !== 'user' });

        // Also update/delete admins collection entry
        const adminRef = firebaseState.db.collection('admins').doc(targetUserId);
        if (newRole === 'user') {
            batch.delete(adminRef);
        } else {
            batch.set(adminRef, { role: newRole, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
        }
        await batch.commit();

        // Log the action
        const callerData = callerDoc.exists ? callerDoc.data() : {};
        await firebaseState.db.collection('logs').add({
            action: 'user_group_changed',
            actorId: req.user.uid,
            actorUsername: callerData.username || req.user.uid,
            targetUserId,
            changes: { newRole },
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({ success: true, message: `Role changed to ${newRole} successfully.` });
    } catch (error) {
        console.error("Error in /admin/change-role:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- VERIFICATION (owner-only toggle) ---
app.post("/admin/set-verification", verifyToken, async (req, res) => {
    try {
        if (req.user.uid !== MASTER_OWNER_UID) {
            const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
            if (!callerDoc.exists || callerDoc.data().role !== 'owner') {
                return res.status(403).json({ success: false, error: "Only the owner can grant verification." });
            }
        }
        const { targetUserId, verified } = req.body;
        if (!targetUserId) return res.status(400).json({ success: false, error: "targetUserId is required" });

        await firebaseState.db.collection('users').doc(targetUserId).update({ verified: !!verified });
        res.json({ success: true, message: `Verification ${verified ? 'granted' : 'revoked'}.` });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- GET UID BY NAME (for admin search) ---
app.get("/admin/get-uid-by-name/:name", verifyToken, async (req, res) => {
    try {
        const snapshot = await firebaseState.db.collection('users').where('username', '==', req.params.name).limit(1).get();
        if (snapshot.empty) return res.status(404).json({ success: false, error: "User not found" });
        res.json({ success: true, uid: snapshot.docs[0].id });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- USER INVENTORY ---
app.get("/user-inventory/:userId", verifyToken, async (req, res) => {
    try {
        const requesterDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        if (!requesterDoc.exists) return res.status(404).json({ success: false, error: "Requester not found" });
        const requesterData = requesterDoc.data();
        // Requires "Eye of the Observer" item (id: 3008) OR admin role
        const adminRoles = ['owner', 'co-owner', 'manager', 'admin'];
        const hasEye = (requesterData.inventory || []).some(i => i.id === 3008);
        const isAdmin = adminRoles.includes(requesterData.role) || req.user.uid === MASTER_OWNER_UID;
        if (!hasEye && !isAdmin) return res.status(403).json({ success: false, error: "You need the Eye of the Observer item." });

        const targetDoc = await firebaseState.db.collection('users').doc(req.params.userId).get();
        if (!targetDoc.exists) return res.status(404).json({ success: false, error: "User not found" });
        const targetData = targetDoc.data();
        res.json({ success: true, username: targetData.username, inventory: targetData.inventory || [] });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- ADMIN TICKET REPLY ---
app.post("/admin/ticket/:ticketId/reply", verifyToken, async (req, res) => {
    try {
        const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        if (!callerDoc.exists) return res.status(404).json({ success: false, error: "Caller not found" });
        const callerData = callerDoc.data();
        const adminRoles = ['owner', 'co-owner', 'manager', 'admin', 'helper'];
        if (!adminRoles.includes(callerData.role) && req.user.uid !== MASTER_OWNER_UID) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }

        const { text } = req.body;
        if (!text || !text.trim()) return res.status(400).json({ success: false, error: "Message text is required" });

        const ticketRef = firebaseState.db.collection('tickets').doc(req.params.ticketId);
        const ticketDoc = await ticketRef.get();
        if (!ticketDoc.exists) return res.status(404).json({ success: false, error: "Ticket not found" });

        const messageData = {
            text: text.trim(),
            senderId: req.user.uid,
            senderName: callerData.username || 'Admin',
            isAdmin: true,
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        };

        await ticketRef.collection('messages').add(messageData);
        await ticketRef.update({
            lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
            lastMessageSnippet: text.trim().substring(0, 80),
            status: 'in_progress'
        });

        res.json({ success: true });
    } catch (error) {
        console.error("Error in admin ticket reply:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- ADMIN GLOBAL WIPE ---
app.post("/admin/wipe-all", verifyToken, async (req, res) => {
    try {
        const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        if (!callerDoc.exists || callerDoc.data().role !== 'owner') {
            return res.status(403).json({ success: false, error: "Access denied. Only owner can perform a global wipe." });
        }

        const { preserveSystem } = req.body;
        const collectionsToClear = ['users', 'inventory', 'trades', 'auction', 'tickets', 'logs', 'global-chat', 'chats', 'leaderboards', 'achievements_tracking', 'promocodes', 'market'];
        
        const results = {};
        for (const collectionName of collectionsToClear) {
            const snapshot = await firebaseState.db.collection(collectionName).get();
            const batch = firebaseState.db.batch();
            let count = 0;
            
            snapshot.docs.forEach(doc => {
                // If preserveSystem is true, we keep owner and co-owner but RESET their progress
                if (preserveSystem && collectionName === 'users') {
                    const userData = doc.data();
                    if (userData.role === 'owner' || userData.role === 'co-owner' || doc.id === MASTER_OWNER_UID) {
                        // Reset progress fields for the owner/co-owner INCLUDING VIP status
                        batch.update(doc.ref, {
                            bonuses: 1000,
                            virtCoins: 0,
                            level: 1,
                            totalClicks: 0,
                            manualClicks: 0,
                            monthlyClicks: 0,
                            weeklyClicks: 0,
                            skillPoints: 1,
                            skills: [],
                            studyingSkills: [],
                            inventory: [],
                            activeCosmetics: [],
                            achievements: [],
                            stars: 0,
                            prestigePoints: 0,
                            vip: false,  // CRITICAL: Always reset VIP status
                            isVipPlatinum: false,  // CRITICAL: Always reset VIP Platinum
                            vipEndDate: null,  // CRITICAL: Always reset VIP end date
                            vipPlatinumActivatedAt: null  // CRITICAL: Always reset VIP Platinum activation
                        });
                        return;
                    }
                }
                
                // Never wipe game_data
                if (collectionName === 'game_data' || doc.id === 'game_data') return;

                batch.delete(doc.ref);
                count++;
            });
            
            if (count > 0) {
                await batch.commit();
            }
            results[collectionName] = count;
        }

        // Re-add the owner if they were deleted (safety measure)
        const ownerData = callerDoc.data();
        await firebaseState.db.collection('users').doc(req.user.uid).set(ownerData);

        res.json({ success: true, message: "Global wipe completed successfully.", collections: results });
    } catch (error) {
        console.error("Error in /admin/wipe-all:", error);
        res.status(500).json({ success: false, error: "Failed to perform global wipe: " + error.message });
    }
});

// --- ADMIN WIPE USER DATA ---
app.post("/admin/wipe-user/:userId", verifyToken, async (req, res) => {
    try {
        const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        if (!callerDoc.exists) return res.status(404).json({ success: false, error: "Caller not found" });
        const callerData = callerDoc.data();
        if (!['owner', 'co-owner'].includes(callerData.role) && req.user.uid !== MASTER_OWNER_UID) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }

        const targetUserId = req.params.userId;
        const targetRef = firebaseState.db.collection('users').doc(targetUserId);
        const targetDoc = await targetRef.get();
        if (!targetDoc.exists) return res.status(404).json({ success: false, error: "User not found" });
        const targetData = targetDoc.data();

        // Reset game progress but keep identity
        await targetRef.update({
            bonuses: 1000, virtCoins: 0, level: 1, totalClicks: 0, manualClicks: 0,
            monthlyClicks: 0, weeklyClicks: 0, skillPoints: 1, skills: [], studyingSkills: [],
            inventory: [], activeCosmetics: [], achievements: [], stars: 0, prestigePoints: 0,
            vip: false,
            isVipPlatinum: false,
            vipEndDate: null,
            vipPlatinumActivatedAt: null
        });

        // Get updated user data to return to client
        const updatedDoc = await targetRef.get();
        const updatedData = updatedDoc.data();

        await firebaseState.db.collection('logs').add({
            action: 'admin_wipe_user',
            actorId: req.user.uid,
            actorUsername: callerData.username || req.user.uid,
            targetUserId,
            timestamp: admin.firestore.FieldValue.serverTimestamp()
        });

        res.json({ success: true, message: "User data wiped.", userData: updatedData });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- APPROVE EXCHANGE REQUEST ---
app.post("/admin/approve-request", verifyToken, async (req, res) => {
    try {
        const callerDoc = await firebaseState.db.collection('users').doc(req.user.uid).get();
        const callerRole = callerDoc.exists ? callerDoc.data().role : 'user';
        if (!['owner', 'co-owner', 'manager'].includes(callerRole) && req.user.uid !== MASTER_OWNER_UID) {
            return res.status(403).json({ success: false, error: "Access denied" });
        }

        const { appId, uid, amount } = req.body;
        if (!appId || !uid || !amount) return res.status(400).json({ success: false, error: "Missing fields" });

        const batch = firebaseState.db.batch();
        batch.update(firebaseState.db.collection('applications').doc(appId), { status: 'approved' });
        batch.update(firebaseState.db.collection('users').doc(uid), {
            virtCoins: admin.firestore.FieldValue.increment(Number(amount))
        });
        await batch.commit();
        res.json({ success: true, message: "Request approved." });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- AVATAR UPLOAD ---
app.post("/upload-avatar", verifyToken, async (req, res) => {
    try {
        const { avatarUrl } = req.body;
        if (!avatarUrl) return res.status(400).json({ success: false, error: "Avatar URL is required" });

        await firebaseState.db.collection("users").doc(req.user.uid).update({
            avatar: avatarUrl
        });

        res.json({ success: true, avatarUrl });
    } catch (error) {
        res.status(500).json({ success: false, error: "Failed to upload avatar" });
    }
});

// REAL AVATAR UPLOAD (file upload)
app.post("/upload-avatar-file", verifyToken, upload.single('avatar'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, error: "File not provided" });
        const avatarUrl = `/uploads/${req.file.filename}`;

        await firebaseState.db.collection("users").doc(req.user.uid).update({
            avatar: avatarUrl
        });

        res.json({ success: true, avatarUrl });
    } catch (error) {
        console.error("Avatar Upload Error:", error);
        res.status(500).json({ success: false, error: "Upload failed" });
    }
});

// --- PROMOCODES ---
app.post("/admin/create-promocode", verifyToken, async (req, res) => {
    try {
        if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false, error: "Admin only." });
        const { code, rewardType, amount } = req.body;
        if (!code || !rewardType || !amount) return res.status(400).json({ success: false, error: "Missing fields" });

        await firebaseState.db.collection("promocodes").doc(code.toUpperCase()).set({
            rewardType,
            amount: Number(amount),
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            usedBy: []
        });

        res.json({ success: true, message: "Promocode created!" });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post("/claim-promocode", verifyToken, async (req, res) => {
    try {
        const { code } = req.body;
        if (!code) return res.status(400).json({ success: false, error: "Code is required" });

        const promoRef = firebaseState.db.collection("promocodes").doc(code.toUpperCase());
        const result = await firebaseState.db.runTransaction(async (t) => {
            const doc = await t.get(promoRef);
            if (!doc.exists) throw new Error("Промокод не найден.");
            
            const data = doc.data();
            if (data.usedBy && data.usedBy.includes(req.user.uid)) throw new Error("Вы уже активировали этот промокод.");
            if (data.maxUses && data.usedBy && data.usedBy.length >= data.maxUses) throw new Error("Промокод больше не действителен.");
            if (data.expiryDate && data.expiryDate.toMillis() < Date.now()) throw new Error("Срок действия промокода истек.");

            const userRef = firebaseState.db.collection("users").doc(req.user.uid);
            const userDoc = await t.get(userRef);
            if (!userDoc.exists) throw new Error("Профиль не найден.");
            const userData = userDoc.data();

            const updates = {};
            if (data.rewardType === 'virt' || data.rewardType === 'VIRT') {
                updates.virtCoins = (userData.virtCoins || 0) + (data.amount || 0);
            } else if (data.rewardType === 'bonuses' || data.rewardType === 'Бонусы') {
                updates.bonuses = (userData.bonuses || 0) + (data.amount || 0);
            } else if (data.rewardType === 'stars' || data.rewardType === 'Звезды') {
                updates.stars = (userData.stars || 0) + (data.amount || 0);
            } else if (data.rewardType === 'item') {
                // For items, we might need to add to inventory
                const inventoryRef = firebaseState.db.collection("inventory").doc(req.user.uid);
                const invDoc = await t.get(inventoryRef);
                const invData = invDoc.exists ? invDoc.data() : { items: [] };
                invData.items.push({
                    id: data.itemId,
                    type: data.itemType || 'click_drop',
                    obtainedAt: Date.now()
                });
                t.set(inventoryRef, invData);
                
                // Update inventory counts collection
                const countRef = firebaseState.db.collection('inventory_counts').doc(String(data.itemId));
                const countDoc = await t.get(countRef);
                const currentCount = countDoc.exists ? (countDoc.data().count || 0) : 0;
                t.update(countRef, {
                    count: currentCount + 1,
                    lastUpdated: admin.firestore.FieldValue.serverTimestamp()
                });
            }

            if (Object.keys(updates).length > 0) {
                t.update(userRef, updates);
            }
            
            t.update(promoRef, { 
                usedBy: admin.firestore.FieldValue.arrayUnion(req.user.uid) 
            });

            return { 
                success: true, 
                message: `Успех! Получено: ${data.amount || ''} ${data.rewardType || 'предмет'}`,
                reward: { type: data.rewardType, amount: data.amount }
            };
        });
        res.json(result);
    } catch (error) {
        console.error("Error claiming promo:", error);
        res.status(400).json({ success: false, error: error.message });
    }
});

// Update inventory count endpoint
app.post('/api/update-inventory-count', verifyToken, async (req, res) => {
    try {
        const { itemId, increment } = req.body;
        if (!itemId || increment === undefined) {
            return res.status(400).json({ success: false, error: 'Missing itemId or increment' });
        }
        
        const countRef = firebaseState.db.collection('inventory_counts').doc(String(itemId));
        const countDoc = await countRef.get();
        const currentCount = countDoc.exists ? (countDoc.data().count || 0) : 0;
        
        await countRef.set({
            count: currentCount + increment,
            lastUpdated: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        
        res.json({ success: true, newCount: currentCount + increment });
    } catch (error) {
        console.error('Error updating inventory count:', error);
        res.status(500).json({ success: false, error: 'Failed to update inventory count' });
    }
});

// --- LEADERBOARD SYNC FUNCTIONS ---
const leaderboardCache = {
    total: { data: null, lastUpdate: 0 },
    monthly: { data: null, lastUpdate: 0 },
    weekly: { data: null, lastUpdate: 0 }
};
const CACHE_TTL = 30000; // 30 seconds cache

async function syncLeaderboards() {
    try {
        const now = Date.now();
        
        // Only update if cache is stale
        if (now - leaderboardCache.total.lastUpdate > CACHE_TTL) {
            const usersSnapshot = await firebaseState.db.collection("users")
                .orderBy("virtCoins", "desc")
                .limit(100)
                .get();
            
            const batch = firebaseState.db.batch();
            const allTimeRef = firebaseState.db.collection("leaderboards").doc("allTime");
            
            const allTimeData = usersSnapshot.docs.map((doc, index) => ({
                uid: doc.id,
                username: doc.data().username,
                avatar: doc.data().avatar,
                value: doc.data().virtCoins || 0,
                virtCoins: doc.data().virtCoins || 0,
                level: doc.data().level || 1,
                role: doc.data().role || 'user',
                vip: doc.data().vip || false,
                isVipPlatinum: doc.data().isVipPlatinum || false,
                verified: doc.data().verified || false,
                activeCosmetics: doc.data().activeCosmetics || [],
                usernameColor: doc.data().usernameColor || null,
                rank: index + 1
            }));
            
            batch.set(allTimeRef, { 
                data: allTimeData, 
                lastUpdated: admin.firestore.FieldValue.serverTimestamp() 
            });
            
            leaderboardCache.total.data = allTimeData;
            leaderboardCache.total.lastUpdate = now;
            
            await batch.commit();
        }
        
        if (now - leaderboardCache.monthly.lastUpdate > CACHE_TTL) {
            const usersSnapshot = await firebaseState.db.collection("users")
                .orderBy("monthlyClicks", "desc")
                .limit(100)
                .get();
            
            const batch = firebaseState.db.batch();
            const monthlyRef = firebaseState.db.collection("leaderboards").doc("monthly");
            
            const monthlyData = usersSnapshot.docs.map((doc, index) => ({
                uid: doc.id,
                username: doc.data().username,
                avatar: doc.data().avatar,
                value: doc.data().monthlyClicks || 0,
                monthlyClicks: doc.data().monthlyClicks || 0,
                virtCoins: doc.data().virtCoins || 0,
                level: doc.data().level || 1,
                role: doc.data().role || 'user',
                vip: doc.data().vip || false,
                isVipPlatinum: doc.data().isVipPlatinum || false,
                verified: doc.data().verified || false,
                activeCosmetics: doc.data().activeCosmetics || [],
                usernameColor: doc.data().usernameColor || null,
                rank: index + 1
            }));
            
            batch.set(monthlyRef, { 
                data: monthlyData, 
                lastUpdated: admin.firestore.FieldValue.serverTimestamp() 
            });
            
            leaderboardCache.monthly.data = monthlyData;
            leaderboardCache.monthly.lastUpdate = now;
            
            await batch.commit();
        }
        
        if (now - leaderboardCache.weekly.lastUpdate > CACHE_TTL) {
            const usersSnapshot = await firebaseState.db.collection("users")
                .orderBy("weeklyClicks", "desc")
                .limit(100)
                .get();
            
            const batch = firebaseState.db.batch();
            const weeklyRef = firebaseState.db.collection("leaderboards").doc("weekly");
            
            const weeklyData = usersSnapshot.docs.map((doc, index) => ({
                uid: doc.id,
                username: doc.data().username,
                avatar: doc.data().avatar,
                value: doc.data().weeklyClicks || 0,
                weeklyClicks: doc.data().weeklyClicks || 0,
                virtCoins: doc.data().virtCoins || 0,
                level: doc.data().level || 1,
                role: doc.data().role || 'user',
                vip: doc.data().vip || false,
                isVipPlatinum: doc.data().isVipPlatinum || false,
                verified: doc.data().verified || false,
                activeCosmetics: doc.data().activeCosmetics || [],
                usernameColor: doc.data().usernameColor || null,
                rank: index + 1
            }));
            
            batch.set(weeklyRef, { 
                data: weeklyData, 
                lastUpdated: admin.firestore.FieldValue.serverTimestamp() 
            });
            
            leaderboardCache.weekly.data = weeklyData;
            leaderboardCache.weekly.lastUpdate = now;
            
            await batch.commit();
        }
        
        console.log("[Leaderboard] Sync completed successfully");
    } catch (error) {
        console.error("[Leaderboard] Sync error:", error);
    }
}

// Schedule leaderboard sync every 5 minutes
function setupLeaderboardSync() {
    nodeCron.schedule("*/5 * * * *", syncLeaderboards);
    // Initial sync
    syncLeaderboards();
}

// --- UPDATED LEADERBOARD ENDPOINTS WITH CACHING ---
app.get("/leaderboard/virtCoins", verifyToken, async (req, res) => {
    try {
        // Use cache if available - map to value field
        if (leaderboardCache.total.data) {
            const mappedData = leaderboardCache.total.data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                virtCoins: p.value,
                role: p.role,
                vip: p.vip,
                verified: p.verified
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        const doc = await firebaseState.db.collection("leaderboards").doc("allTime").get();
        if (doc.exists) {
            const data = doc.data().data || [];
            const mappedData = data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                virtCoins: p.value,
                role: p.role,
                vip: p.vip,
                isVipPlatinum: p.isVipPlatinum,
                verified: p.verified,
                activeCosmetics: p.activeCosmetics || [],
                usernameColor: p.usernameColor || null
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        // Fallback to direct query
        const snapshot = await firebaseState.db.collection("users")
            .orderBy("virtCoins", "desc")
            .limit(10)
            .get();
        const results = snapshot.docs.map(doc => ({ 
            uid: doc.id, 
            username: doc.data().username, 
            avatar: doc.data().avatar, 
            virtCoins: doc.data().virtCoins || 0,
            role: doc.data().role,
            vip: doc.data().vip,
            isVipPlatinum: doc.data().isVipPlatinum,
            verified: doc.data().verified,
            activeCosmetics: doc.data().activeCosmetics || [],
            usernameColor: doc.data().usernameColor || null
        }));
        res.json({ success: true, leaderboard: results });
    } catch (error) {
        console.error("Leaderboard error:", error);
        res.status(500).json({ success: false, error: "Leaderboard error" });
    }
});

app.get("/leaderboard/monthlyClicks", verifyToken, async (req, res) => {
    try {
        // Use cache if available - map to value field
        if (leaderboardCache.monthly.data) {
            const mappedData = leaderboardCache.monthly.data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                monthlyClicks: p.value,
                role: p.role,
                vip: p.vip,
                isVipPlatinum: p.isVipPlatinum,
                verified: p.verified,
                activeCosmetics: p.activeCosmetics || [],
                usernameColor: p.usernameColor || null
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        const doc = await firebaseState.db.collection("leaderboards").doc("monthly").get();
        if (doc.exists) {
            const data = doc.data().data || [];
            const mappedData = data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                monthlyClicks: p.value,
                role: p.role,
                vip: p.vip,
                isVipPlatinum: p.isVipPlatinum,
                verified: p.verified,
                activeCosmetics: p.activeCosmetics || [],
                usernameColor: p.usernameColor || null
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        // Fallback to direct query
        const snapshot = await firebaseState.db.collection("users")
            .orderBy("monthlyClicks", "desc")
            .limit(10)
            .get();
        const results = snapshot.docs.map(doc => ({ 
            uid: doc.id, 
            username: doc.data().username, 
            avatar: doc.data().avatar, 
            monthlyClicks: doc.data().monthlyClicks || 0,
            role: doc.data().role,
            vip: doc.data().vip,
            isVipPlatinum: doc.data().isVipPlatinum,
            verified: doc.data().verified,
            activeCosmetics: doc.data().activeCosmetics || [],
            usernameColor: doc.data().usernameColor || null
        }));
        res.json({ success: true, leaderboard: results });
    } catch (error) {
        console.error("Leaderboard error:", error);
        res.status(500).json({ success: false, error: "Leaderboard error" });
    }
});

app.get("/leaderboard/weeklyClicks", verifyToken, async (req, res) => {
    try {
        // Use cache if available - map to value field
        if (leaderboardCache.weekly.data) {
            const mappedData = leaderboardCache.weekly.data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                weeklyClicks: p.value,
                role: p.role,
                vip: p.vip,
                isVipPlatinum: p.isVipPlatinum,
                verified: p.verified,
                activeCosmetics: p.activeCosmetics || [],
                usernameColor: p.usernameColor || null
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        const doc = await firebaseState.db.collection("leaderboards").doc("weekly").get();
        if (doc.exists) {
            const data = doc.data().data || [];
            const mappedData = data.map(p => ({
                uid: p.uid,
                username: p.username,
                avatar: p.avatar,
                weeklyClicks: p.value,
                role: p.role,
                vip: p.vip,
                isVipPlatinum: p.isVipPlatinum,
                verified: p.verified,
                activeCosmetics: p.activeCosmetics || [],
                usernameColor: p.usernameColor || null
            }));
            return res.json({ success: true, leaderboard: mappedData.slice(0, 10) });
        }
        
        // Fallback to direct query
        const snapshot = await firebaseState.db.collection("users")
            .orderBy("weeklyClicks", "desc")
            .limit(10)
            .get();
        const results = snapshot.docs.map(doc => ({ 
            uid: doc.id, 
            username: doc.data().username, 
            avatar: doc.data().avatar, 
            weeklyClicks: doc.data().weeklyClicks || 0,
            role: doc.data().role,
            vip: doc.data().vip,
            isVipPlatinum: doc.data().isVipPlatinum,
            verified: doc.data().verified,
            activeCosmetics: doc.data().activeCosmetics || [],
            usernameColor: doc.data().usernameColor || null
        }));
        res.json({ success: true, leaderboard: results });
    } catch (error) {
        console.error("Leaderboard error:", error);
        res.status(500).json({ success: false, error: "Leaderboard error" });
    }
});

// --- REFRESH / REGENERATE (Regen) ---
app.post("/admin/refresh-black-market", verifyToken, async (req, res) => {
    if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false });
    try {
        const marketRef = firebaseState.db.collection("game_data").doc("blackMarket");
        await marketRef.set({ nextUpdate: 0 }, { merge: true }); // Force refresh on next visit
        res.json({ success: true, message: "Refresh triggered." });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.post("/admin/refresh-quests", verifyToken, async (req, res) => {
    if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false });
    try {
        // Clear global quest state doc
        await firebaseState.db.collection("game_data").doc("quests").set({ forceRefreshAt: Date.now() }, { merge: true });
        res.json({ success: true, message: "Regeneration triggered." });
    } catch (error) { res.status(500).json({ success: false }); }
});

// --- FIRESTORE INITIALIZATION (Migration) ---
const initGameDataSnapshot = async () => {
    try {
        const metaRef = firebaseState.db.collection("game_data").doc("metadata");
        const doc = await metaRef.get();
        if (doc.exists && doc.data().initialized) return;

        console.log("🚀 Running GameData Migration to Firestore...");
        
        const batch = firebaseState.db.batch();
        batch.set(firebaseState.db.collection("game_data").doc("shop"), { shopItems, vipShopItems, soulShopItems });
        batch.set(firebaseState.db.collection("game_data").doc("cosmeticItems"), { cosmeticItems, avatars });
        batch.set(firebaseState.db.collection("game_data").doc("skillTree"), { skillTree });
        batch.set(firebaseState.db.collection("game_data").doc("achievements"), { achievements });
        batch.set(firebaseState.db.collection("game_data").doc("quests_pool"), { daily: dailyQuestsPool, weekly: weeklyQuestsPool });
        batch.set(firebaseState.db.collection("game_data").doc("black_market_pool"), { blackshopitems });
        batch.set(metaRef, { initialized: true, lastMigration: Date.now() });
        
        await batch.commit();
        console.log("✅ GameData Migration Complete.");
    } catch (error) {
        console.error("🔥 Migration Failed:", error);
    }
};

app.post("/admin/init-firestore", verifyToken, async (req, res) => {
    if (req.user.uid !== MASTER_OWNER_UID) return res.status(403).json({ success: false });
    await initGameDataSnapshot();
    res.json({ success: true, message: "Initialization complete." });
});


// --- SCHEDULED TASKS ---
async function checkLeaderboardResets() {
    try {
        const now = new Date();
        const startOfWeek = new Date(now);
        const day = startOfWeek.getDay(), diff = startOfWeek.getDate() - day + (day == 0 ? -6 : 1);
        startOfWeek.setDate(diff);
        startOfWeek.setHours(0, 0, 0, 0);
        
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        const weekStr = startOfWeek.getTime().toString();
        const monthStr = startOfMonth.toString();
        
        const metaRef = firebaseState.db.collection("game_data").doc("leaderboardResets");
        const metaDoc = await metaRef.get();
        const meta = metaDoc.exists ? metaDoc.data() : { lastWeeklyReset: "0", lastMonthlyReset: "0" };
        
        const batchSize = 100;

        if (meta.lastWeeklyReset !== weekStr) {
            console.log("[CRON] Performing weekly leaderboard reset...");
            const usersSnapshot = await firebaseState.db.collection("users").get();
            let batch = firebaseState.db.batch();
            let count = 0;
            for (const doc of usersSnapshot.docs) {
                batch.update(doc.ref, { weeklyClicks: 0 });
                count++;
                if (count >= batchSize) { await batch.commit(); batch = firebaseState.db.batch(); count = 0; }
            }
            if (count > 0) await batch.commit();
            await metaRef.set({ lastWeeklyReset: weekStr }, { merge: true });
            console.log("[CRON] Weekly leaderboard reset complete.");
        }

        if (meta.lastMonthlyReset !== monthStr) {
             console.log("[CRON] Performing monthly leaderboard reset...");
             const usersSnapshot = await firebaseState.db.collection("users").get();
             let batch = firebaseState.db.batch();
             let count = 0;
             for (const doc of usersSnapshot.docs) {
                 batch.update(doc.ref, { monthlyClicks: 0 });
                 count++;
                 if (count >= batchSize) { await batch.commit(); batch = firebaseState.db.batch(); count = 0; }
             }
             if (count > 0) await batch.commit();
             await metaRef.set({ lastMonthlyReset: monthStr }, { merge: true });
             console.log("[CRON] Monthly leaderboard reset complete.");
        }

    } catch(error) {
        console.error("[CRON] Error during leaderboard reset:", error);
    }
}

function setupCronJobs() {
    // Run every hour to check resets
    nodeCron.schedule("0 * * * *", checkLeaderboardResets);
}


// Admin endpoints (placeholders)
app.get("/api/admin/stats", verifyToken, async (req, res) => {
    res.json({ success: true, stats: { players: 1 } });
});

// --- SHOP ENDPOINTS ---
app.post("/shop/buy-with-stars", verifyToken, async (req, res) => {
    try {
        const { itemId, cost } = req.body;
        const userId = req.user.uid;
        
        if (!itemId || cost === undefined) {
            return res.status(400).json({ success: false, error: "Missing itemId or cost" });
        }
        
        const userRef = firebaseState.db.collection("users").doc(userId);
        const userDoc = await userRef.get();
        
        if (!userDoc.exists) {
            return res.status(404).json({ success: false, error: "User not found" });
        }
        
        const userData = userDoc.data();
        const currentStars = userData.stars || 0;
        
        if (currentStars < cost) {
            return res.status(400).json({ success: false, error: "Insufficient stars" });
        }
        
        // Deduct stars and add item to inventory
        const newStars = currentStars - cost;
        
        // Get item data from shops
        const allItems = [...shopItems, ...vipShopItems, ...cosmeticItems];
        const itemData = allItems.find(item => item.id === itemId);
        
        if (!itemData) {
            return res.status(404).json({ success: false, error: "Item not found" });
        }
        
        const inventoryItem = { ...itemData, acquiredAt: Date.now() };
        
        await userRef.update({
            stars: newStars,
            inventory: admin.firestore.FieldValue.arrayUnion(inventoryItem)
        });
        
        res.json({ 
            success: true, 
            message: `Successfully purchased ${itemData.name} for ${cost} stars!`,
            remainingStars: newStars
        });
        
    } catch (error) {
        console.error("Error in /shop/buy-with-stars:", error);
        res.status(500).json({ success: false, error: error.message || "Failed to purchase item" });
    }
});

// --- API TO GET ITEM COUNT FOR MINT NUMBER ---
app.get("/api/item-count/:itemId", verifyToken, async (req, res) => {
    try {
        const { itemId } = req.params;
        const itemIdNum = parseInt(itemId);
        
        if (!itemIdNum || isNaN(itemIdNum)) {
            return res.status(400).json({ success: false, error: "Invalid item ID" });
        }
        
        // Count all instances of this item across all users
        const usersSnapshot = await firebaseState.db.collection('users').get();
        let totalCount = 0;
        
        usersSnapshot.forEach(doc => {
            const userData = doc.data();
            if (userData.inventory) {
                const itemCount = userData.inventory.filter(item => item.id === itemIdNum).length;
                totalCount += itemCount;
            }
        });
        
        res.json({ success: true, count: totalCount });
    } catch (error) {
        console.error("Error in /api/item-count:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// --- API TO UPDATE INVENTORY COUNT ---
app.post("/api/update-inventory-count", verifyToken, async (req, res) => {
    try {
        const { itemId, increment } = req.body;
        const itemIdNum = parseInt(itemId);
        
        if (!itemIdNum || isNaN(itemIdNum) || typeof increment !== 'number') {
            return res.status(400).json({ success: false, error: "Invalid parameters" });
        }
        
        const countRef = firebaseState.db.collection('inventory_counts').doc(String(itemIdNum));
        await countRef.set({
            count: admin.firestore.FieldValue.increment(increment),
            lastUpdated: admin.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
        
        res.json({ success: true });
    } catch (error) {
        console.error("Error in /api/update-inventory-count:", error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// START APP
const startApp = async () => {
    try {
        console.log("🔄 Initializing Firebase Admin SDK...");
        const success = await initializeFirebase();
        if (!success || !firebaseState.db) {
            throw new Error("Firebase Admin SDK initialization failed.");
        }
        console.log("✅ Firebase Admin SDK initialized successfully.");

        setupCronJobs();
        setupLeaderboardSync(); // Setup leaderboard sync
        await checkLeaderboardResets();

        app.listen(PORT, () => {
            console.log(`✅ Сервер запущен на http://localhost:${PORT}`);
        });

    } catch (error) {
        console.error("🔥 CRITICAL: Failed to start the application.", error);
        process.exit(1);
    }
};

startApp();