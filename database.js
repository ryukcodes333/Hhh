const mongoose = require('mongoose')

const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://TheNewWorld:Adeola123%23@thenewworld.gqeitiy.mongodb.net/?appName=TheNewWorld'

let isConnected = false

async function connectDB() {
  if (isConnected) return
  try {
    await mongoose.connect(MONGO_URI)
    isConnected = true
    console.log('✅ MongoDB connected successfully')

    // Drop legacy non-sparse unique indexes left over from old schemas.
    // They block inserts because missing fields are indexed as null.
    try {
      const usersCol = mongoose.connection.db.collection('users')
      const indexes = await usersCol.indexes()
      for (const name of ['jid_1', 'userId_1']) {
        const idx = indexes.find(i => i.name === name)
        // jid_1 is only stale if non-sparse; userId_1 isn't in the schema at all
        if (idx && (name === 'userId_1' || !idx.sparse)) {
          await usersCol.dropIndex(name)
          console.log(`🗑️  Dropped stale ${name} index from users collection`)
        }
      }
    } catch (idxErr) {
      console.warn('⚠️  Could not clean user indexes:', idxErr.message)
    }
  } catch (err) {
    console.error('❌ MongoDB connection error:', err.message)
    console.warn('⚠️  Server starting without database connection.')
  }
}

// ── Diagnostics ───────────────────────────────────────────────────────────
// Cheap, side-effect-free checks used by the .ping / .diag commands to
// figure out whether slowness is coming from Mongo, the event loop, or
// somewhere else — instead of guessing.
async function dbPing() {
  const start = Date.now()
  try {
    await mongoose.connection.db.admin().ping()
    return { ok: true, ms: Date.now() - start }
  } catch (err) {
    return { ok: false, ms: Date.now() - start, error: err.message }
  }
}

function dbStatus() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting']
  return states[mongoose.connection.readyState] || 'unknown'
}

connectDB()

// ── Schemas ────────────────────────────────────────────────────────────────

const userSchema = new mongoose.Schema({
  phone:      { type: String, unique: true, sparse: true },
  name:       { type: String, default: 'Unknown' },
  password:   { type: String, default: null },
  wallet:     { type: Number, default: 51500 },
  bank:       { type: Number, default: 0 },
  bank_limit: { type: Number, default: 50000 },
  gems:       { type: Number, default: 0 },
  stardust:   { type: Number, default: 0 }, // duplicate-card conversion currency (.stardust)
  xp:         { type: Number, default: 0 },
  rpg_xp:     { type: Number, default: 0 },
  rpg_wallet: { type: Number, default: 0 },
  level:      { type: Number, default: 1 },
  streak:     { type: Number, default: 0 },
  banned:     { type: Boolean, default: false },
  ban_reason: { type: String,  default: '' },
  ban_mod:    { type: String,  default: '' },
  premium:    { type: Boolean, default: false },
  role:       { type: String, default: 'member' },
  title:      { type: String, default: 'Newcomer' },
  bio:        { type: String, default: '' },
  pokemon_badges: { type: Number, default: 0 },
  pokemon_wins:   { type: Number, default: 0 },
  pokemon_losses: { type: Number, default: 0 },
  // Saved party presets (.party save/saves/load/delete)
  party_presets:  {
    type: [{
      name:       String,
      pokemonIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'UserPokemon' }],
    }],
    default: [],
  },
  created_at:     { type: Date, default: Date.now },
  reputation:     { type: Number, default: 0 },
  class_name:     { type: String, default: null },
  skill_xp:       { type: String, default: '{}' },
  equipped:       { type: mongoose.Schema.Types.Mixed, default: {} }, // { weapon, armor, helmet, boots, accessory } — item names from Inventory
  dungeon_floor:  { type: Number, default: 0 }, // highest floor reached, for resuming/flavor text
  dungeons_cleared: { type: Number, default: 0 },
  battles_won:      { type: Number, default: 0 },
  bosses_defeated:  { type: Number, default: 0 },
  forgeStones:      { type: Number, default: 0 }, // .forge material
  enhancement:      { type: Number, default: 0 }, // .forge upgrade tier, +0 to +10
  rpg_prestige:     { type: Number, default: 0 }, // .rpgprestige tier
  profile_pp:     { type: String, default: null },
  profile_bg:     { type: String, default: null },
  profile_frame:  { type: Number, default: 1 },
  equipped_frame: { type: String, default: null },
  jid:            { type: String, unique: true, sparse: true },
  reg_ip:         { type: String, default: null }, // first IP seen at registration (portal-captured; WA-only .reg/.link accounts have none)
  ip_history:     { type: [{ ip: String, seenAt: { type: Date, default: Date.now } }], default: [] }, // appended on portal registration + each web login/OTP transfer
  active_contract: { type: String, default: null }, // JSON blob: live Hunter contract encounter state (hunter.js)
  hunter:          { type: mongoose.Schema.Types.Mixed, default: null }, // Hunter System profile: rank, stats, titles, discovered locations, buffs (hunter.js)
  rpgv2:          { type: mongoose.Schema.Types.Mixed, default: null }, // new .rpg system state (commands/rpg.js)
  // Gambling stats (commands/gamble.js — .gamble stats/history/top)
  gamble_played:           { type: Number, default: 0 },
  gamble_won:              { type: Number, default: 0 },
  gamble_lost:             { type: Number, default: 0 },
  gamble_wagered:          { type: Number, default: 0 },
  gamble_payout:           { type: Number, default: 0 },
  gamble_biggest_win:      { type: Number, default: 0 },
  gamble_biggest_win_game: { type: String, default: '' },
  gamble_biggest_loss:     { type: Number, default: 0 },
  gamble_history:          { type: [mongoose.Schema.Types.Mixed], default: [] }, // capped ring buffer, newest first
}, { timestamps: true })

const groupSchema = new mongoose.Schema({
  group_id:        { type: String, unique: true },
  name:            { type: String, default: '' },
  antilink:        { type: Boolean, default: false },
  antilink_action: { type: String, default: 'warn' },
  antispam:        { type: Boolean, default: false },
  welcome:         { type: Boolean, default: false },
  welcome_msg:     { type: String, default: '' },
  leave:           { type: Boolean, default: false },
  leave_msg:       { type: String, default: '' },
  muted:           { type: Boolean, default: false },
  // Per-user mutes (distinct from the whole-group `muted` flag above).
  // `until: null` means muted indefinitely until .unmute is used.
  muted_users:     { type: [{ phone: String, until: { type: Date, default: null } }], default: [] },
  pokemon_enabled:   { type: Boolean, default: false },
  antibot:           { type: Boolean, default: false },
  cardspawn_enabled: { type: Boolean, default: false },
  cardspawn_today:   { type: Number,  default: 0 },
  cardspawn_date:    { type: String,  default: '' },
  cardspawn_next:    { type: Date,    default: null },
}, { timestamps: true })

const warningSchema = new mongoose.Schema({
  user_phone: String,
  group_id:   String,
  reason:     String,
  by_phone:   String,
}, { timestamps: true })

const afkSchema = new mongoose.Schema({
  phone:    { type: String, unique: true },
  reason:   String,
  since:    { type: Date, default: Date.now },
  mentions: { type: Number, default: 0 },
})

const messageSchema = new mongoose.Schema({
  user_phone: String,
  group_id:   String,
  created_at: { type: Date, default: Date.now },
})

// Singleton config doc — currently just the gambling win rate, but built to
// hold other tunables later without another migration.
const gamblingConfigSchema = new mongoose.Schema({
  key:      { type: String, unique: true, default: 'main' },
  win_rate: { type: Number, default: 0.55 }, // 0–1, .setwin command in gamble.js
}, { timestamps: true })

const lotteryStateSchema = new mongoose.Schema({
  key:         { type: String, unique: true, default: 'main' },
  jackpot:     { type: Number, default: 0 },
  entry_price: { type: Number, default: 500 },
  entries:     { type: [{ phone: String, count: Number }], default: [] },
  last_winner:      { type: String, default: null },
  last_winner_name: { type: String, default: null },
  last_payout:      { type: Number, default: 0 },
  drawn_at:         { type: Date,   default: null },
})

const cooldownSchema = new mongoose.Schema({
  phone:      String,
  command:    String,
  expires_at: Date,
})
cooldownSchema.index({ phone: 1, command: 1 }, { unique: true })

// Daily usage counters — resets automatically once `date` (UTC YYYY-MM-DD)
// no longer matches today, e.g. capping `.exped hunt` to N uses/day.
const dailyUsageSchema = new mongoose.Schema({
  phone:   String,
  command: String,
  date:    String, // 'YYYY-MM-DD' (UTC)
  count:   { type: Number, default: 0 },
})
dailyUsageSchema.index({ phone: 1, command: 1, date: 1 }, { unique: true })

const inventorySchema = new mongoose.Schema({
  phone:    String,
  item:     String,
  quantity: { type: Number, default: 1 },
})
inventorySchema.index({ phone: 1, item: 1 }, { unique: true })

// ── Quest system ────────────────────────────────────────────────────────────
// Kept fully separate from `Inventory` (.bag) so quest materials never mix
// with Pokémon/gameplay items.
const questBagSchema = new mongoose.Schema({
  phone:    String,
  item:     String,
  quantity: { type: Number, default: 1 },
})
questBagSchema.index({ phone: 1, item: 1 }, { unique: true })

const questProgressSchema = new mongoose.Schema({
  phone:               { type: String, unique: true },
  active_quest_id:     { type: String, default: null },
  progress:            { type: mongoose.Schema.Types.Mixed, default: {} }, // { iron: 3, stone: 3 }
  completed_quest_ids: { type: [String], default: [] },
  recent_quest_types:  { type: [String], default: [] }, // last few types, avoids repeats
  unlocked_recipe_ids: { type: [String], default: [] },
}, { timestamps: true })

const cardSchema = new mongoose.Schema({
  name:        String,
  tier:        String,
  series:      String,
  price:       { type: Number, default: 35000 },
  image_url:   String,
  rarity:      String,
  uploaded_by: String,
  external_id: { type: String, sparse: true },
}, { timestamps: true })

const userCardSchema = new mongoose.Schema({
  phone:   String,
  card_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Card' },
  in_deck: { type: Boolean, default: false },
  value:   { type: Number, default: 0 }, // this copy's rolled value (base-1000 → base), set at claim time
}, { timestamps: true })

// One row per completed .cg card transfer — used by .dual to spot one-way
// resource-draining between accounts (a classic dual-account farming tell).
const transferLogSchema = new mongoose.Schema({
  from_phone: String,
  to_phone:   String,
  card_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'Card' },
  card_name:  String,
}, { timestamps: true })
transferLogSchema.index({ from_phone: 1, to_phone: 1 })
transferLogSchema.index({ to_phone: 1 })

const userPokemonSchema = new mongoose.Schema({
  phone:      String,
  name:       String,
  pokemon_id: Number,
  level:      { type: Number, default: 1 },
  xp:         { type: Number, default: 0 },
  hp:         Number,
  current_hp: Number,
  max_hp:     Number,
  attack:     Number,
  defense:    Number,
  sp_atk:     Number,
  sp_def:     Number,
  speed:      Number,
  nature:     String,
  base_xp:    Number,
  in_party:   { type: Boolean, default: true },
  is_shiny:   { type: Boolean, default: false },
  types:      { type: [String], default: [] },
  moves:      { type: [String], default: [] },
  abilities:  { type: [String], default: [] },
  ball:       { type: String, default: 'pokeball' },
  slot:       { type: Number, default: 1 },
  // PC storage order (independent of party `slot`), set by .party build /
  // .party set / .pc sort. Left null until first assigned; unassigned
  // Pokémon fall to the end of PC listings.
  pc_slot:    { type: Number, default: null },
  height:     Number,
  weight:     Number,
  location:   String,
  friendship: { type: Number, default: 0, min: 0, max: 255 },
}, { timestamps: true })

const gameSchema = new mongoose.Schema({
  group_id:  String,
  game_type: String,
  players:   mongoose.Schema.Types.Mixed,
  state:     mongoose.Schema.Types.Mixed,
  active:    { type: Boolean, default: true },
}, { timestamps: true })

const summerTokenSchema = new mongoose.Schema({
  phone:        { type: String, unique: true },
  tokens:       { type: Number, default: 0 },
  last_claimed: Date,
})

const guildSchema = new mongoose.Schema({
  name:         { type: String, unique: true },
  leader_phone: String,
  member_count: { type: Number, default: 1 },
  xp:           { type: Number, default: 0 },
  level:        { type: Number, default: 1 },
  treasury:     { type: Number, default: 0 }, // $ Apples donated to the guild
  gems:         { type: Number, default: 0 },
  wins:         { type: Number, default: 0 },
  losses:       { type: Number, default: 0 },
  unlocked_routes: { type: [String], default: ['lost_forest'] }, // route ids unlocked by guild level
}, { timestamps: true })

const guildMemberSchema = new mongoose.Schema({
  guild_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'Guild' },
  phone:     String,
  is_leader: { type: Boolean, default: false },
})

// ── Guild Expedition system ─────────────────────────────────────────────────
// One active expedition doc per guild (upserted). Tracks the shared progress
// bar, per-route objectives, contributor points, and an optional boss fight.
const guildExpeditionSchema = new mongoose.Schema({
  guild_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'Guild', unique: true },
  route_id:       { type: String, default: 'lost_forest' },
  progress:       { type: Number, default: 0 },
  target:         { type: Number, default: 10000 },
  battles_done:    { type: Number, default: 0 },
  battles_target:  { type: Number, default: 50 },
  pokemon_found:   { type: Number, default: 0 },
  pokemon_target:  { type: Number, default: 25 },
  loot_found:      { type: Number, default: 0 },
  loot_target:     { type: Number, default: 60 },
  contributors:    { type: [{ phone: String, name: String, points: Number }], default: [] },
  boss_spawned:    { type: Boolean, default: false },
  boss_name:       { type: String, default: '' },
  boss_emoji:      { type: String, default: '👹' },
  boss_hp:         { type: Number, default: 0 },
  boss_max_hp:     { type: Number, default: 0 },
  boss_defeated:   { type: Boolean, default: false },
  weather:         { type: String, default: 'Clear' },
  weather_emoji:   { type: String, default: '☀️' },
  temperature:     { type: Number, default: 24 },
  started_at:      { type: Date, default: Date.now },
  expires_at:      { type: Date, default: () => new Date(Date.now() + 24 * 3600000) },
}, { timestamps: true })

const loanSchema = new mongoose.Schema({
  phone:       { type: String, unique: true },
  amount:      { type: Number, default: 0 },
  interest:    { type: Number, default: 0 },
  total_due:   { type: Number, default: 0 },
  tier:        { type: String, default: 'Bronze' },
  issued_at:   { type: Date, default: Date.now },
  due_date:    { type: Date },
}, { timestamps: true })

const blacklistSchema = new mongoose.Schema({
  group_id: String,
  word:     String,
})
blacklistSchema.index({ group_id: 1, word: 1 }, { unique: true })

const disabledCommandSchema = new mongoose.Schema({
  command: { type: String, unique: true },
  reason:  String,
})

// Singleton document that stores the bot's trained AI persona (name + facts).
// Staff can update these via .aitrain. Groq uses them as a dynamic system prompt.
const aiBotPersonaSchema = new mongoose.Schema({
  singleton: { type: String, default: 'main', unique: true },
  name:      { type: String, default: '' },
  facts:     { type: [String], default: [] },
}, { timestamps: true })

// Custom staff-uploaded frames — image stored as base64, equipped via .setframe <name>
const frameSchema = new mongoose.Schema({
  name:           { type: String,  required: true, unique: true, lowercase: true, trim: true },
  image:          { type: String,  required: true },
  mimeType:       { type: String,  default: 'image/png' },
  uploadedBy:     { type: String,  default: null },
  // When true, this frame's image IS the card background (wallpaper replaced at full quality).
  // When false (default), the image is a transparent overlay composited on top of the card.
  has_background: { type: Boolean, default: false },
  createdAt:      { type: Date,    default: Date.now },
})

// Additional bot instances connected by the owner via .pair <number>
const pairedBotSchema = new mongoose.Schema({
  phone:              { type: String, required: true, unique: true },
  jid:                { type: String, default: null },
  name:               { type: String, default: 'Aqua' },       // in-chat "bot name" (.name / applyBotName)
  menuImage:          { type: String, default: null },
  menuImageMime:      { type: String, default: null },
  whatsappName:       { type: String, default: null },         // WA account's own profile display name
  waProfileImage:     { type: String, default: null },         // base64 — pushed via sock.updateProfilePicture
  waProfileImageMime: { type: String, default: null },
  identityApplied:    { type: Boolean, default: false },       // set true once profile pic/name pushed to WA
  pairedBy:           { type: String, default: null },
  connected:          { type: Boolean, default: false },
  createdAt:          { type: Date, default: Date.now },
})

// ── Assets / Trading economy (land, business, property, vehicles, stocks,
// auctions, trades) ─────────────────────────────────────────────────────────
// Catalog data (prices, income rates, dev costs) lives in assets.js as plain
// constants — these schemas only store what a specific user owns / has listed.

const ownedLandSchema = new mongoose.Schema({
  phone:       { type: String, required: true },
  type:        { type: String, required: true }, // farmland | city | coastal | mountain
  name:        { type: String, default: null },  // player-given name, e.g. "Moonlight Estate"
  value:       { type: Number, default: 0 },
  development: { type: String, default: null },  // null | shop | office | hotel | factory
  lastCollected: { type: Date, default: Date.now },
}, { timestamps: true })

const ownedPropertySchema = new mongoose.Schema({
  phone: { type: String, required: true },
  type:  { type: String, required: true }, // apartment | office | hotel
  value: { type: Number, default: 0 },
  lastCollected: { type: Date, default: Date.now },
}, { timestamps: true })

// Singleton doc tracking live goods-market prices (drift applied on read/tick).
const marketStateSchema = new mongoose.Schema({
  singleton: { type: String, default: 'main', unique: true },
  prices:    { type: mongoose.Schema.Types.Mixed, default: {} }, // { rice: 650, ... }
  updatedAt: { type: Date, default: Date.now },
})

const auctionSchema = new mongoose.Schema({
  seller_phone:  { type: String, required: true },
  assetType:     { type: String, required: true }, // land | property
  assetId:       { type: mongoose.Schema.Types.ObjectId, required: true },
  assetLabel:    { type: String, default: '' },
  startingBid:   { type: Number, default: 0 },
  currentBid:    { type: Number, default: 0 },
  highestBidder: { type: String, default: null },
  endsAt:        { type: Date, required: true },
  active:        { type: Boolean, default: true },
}, { timestamps: true })

const tradeOfferSchema = new mongoose.Schema({
  userA:      { type: String, required: true },
  userB:      { type: String, required: true },
  itemsA:     { type: [mongoose.Schema.Types.Mixed], default: [] }, // { kind:'money',amount } | { kind:'land'|'property', id, label, value }
  itemsB:     { type: [mongoose.Schema.Types.Mixed], default: [] },
  confirmedA: { type: Boolean, default: false },
  confirmedB: { type: Boolean, default: false },
  status:     { type: String, default: 'pending' }, // pending | completed | cancelled
}, { timestamps: true })

// ── Models ─────────────────────────────────────────────────────────────────

const User           = mongoose.model('User',           userSchema)
const Group          = mongoose.model('Group',          groupSchema)
const AiBotPersona   = mongoose.model('AiBotPersona',   aiBotPersonaSchema)
const Warning        = mongoose.model('Warning',        warningSchema)
const AFK            = mongoose.model('AFK',            afkSchema)
const Message        = mongoose.model('Message',        messageSchema)
const Cooldown       = mongoose.model('Cooldown',       cooldownSchema)
const DailyUsage     = mongoose.model('DailyUsage',     dailyUsageSchema)
const LotteryState   = mongoose.model('LotteryState',   lotteryStateSchema)
const GamblingConfig = mongoose.model('GamblingConfig', gamblingConfigSchema)
const Inventory      = mongoose.model('Inventory',      inventorySchema)
const QuestBag       = mongoose.model('QuestBag',       questBagSchema)
const QuestProgress  = mongoose.model('QuestProgress',  questProgressSchema)
const Card           = mongoose.model('Card',           cardSchema)
const UserCard       = mongoose.model('UserCard',       userCardSchema)
const TransferLog    = mongoose.model('TransferLog',    transferLogSchema)
const UserPokemon    = mongoose.model('UserPokemon',    userPokemonSchema)
const Game           = mongoose.model('Game',           gameSchema)
const SummerToken    = mongoose.model('SummerToken',    summerTokenSchema)
const Guild          = mongoose.model('Guild',          guildSchema)
const GuildMember    = mongoose.model('GuildMember',    guildMemberSchema)
const GuildExpedition = mongoose.model('GuildExpedition', guildExpeditionSchema)
const Loan           = mongoose.model('Loan',           loanSchema)
const Blacklist      = mongoose.model('Blacklist',      blacklistSchema)
const DisabledCommand= mongoose.model('DisabledCommand',disabledCommandSchema)
const Frame          = mongoose.model('Frame',          frameSchema)
const PairedBot       = mongoose.model('PairedBot',       pairedBotSchema)
const OwnedLand       = mongoose.model('OwnedLand',       ownedLandSchema)
const OwnedProperty   = mongoose.model('OwnedProperty',   ownedPropertySchema)
const MarketState     = mongoose.model('MarketState',     marketStateSchema)
const Auction         = mongoose.model('Auction',         auctionSchema)
const TradeOffer      = mongoose.model('TradeOffer',      tradeOfferSchema)

// ── Helpers ────────────────────────────────────────────────────────────────

function cleanPhone(phone) {
  if (!phone) return ''
  return String(phone).split('@')[0].split(':')[0]
}

// ── User functions ─────────────────────────────────────────────────────────

async function getUser(phone) {
  phone = cleanPhone(phone)
  return User.findOne({ phone }).lean()
}

async function createUser(phone, name) {
  phone = cleanPhone(phone)
  try {
    const u = await User.create({ phone, name: name || phone, wallet: 51500, bank: 0, gems: 0, xp: 0, level: 1 })
    return u.toObject()
  } catch (err) {
    if (err.code === 11000) return getUser(phone)
    console.error('createUser error:', err.message)
    return null
  }
}

async function getOrCreateUser(phone, name, jid) {
  // ── JID-first lookup (post-WA↔web link) ──────────────────────────────────
  // After a user links their WhatsApp to their web account via .link, the master
  // record stores the web phone. The bot's sender phone (from the JID) may differ.
  // Look up by JID first so the bot always reads/writes the canonical master record.
  if (jid) {
    try {
      const cleanedJid = String(jid).includes('@') ? jid : `${jid}@s.whatsapp.net`
      const byJid = await User.findOne({ jid: cleanedJid }).lean()
      if (byJid) {
        console.log(`[getOrCreateUser] found by JID: phone=${byJid.phone} jid=${cleanedJid}`)
        return byJid
      }
    } catch {}
  }
  // ── Phone-based lookup / create ───────────────────────────────────────────
  phone = cleanPhone(phone)
  try {
    let user = await getUser(phone)
    if (!user) user = await createUser(phone, name)
    if (!user) return { phone, name: name || phone, wallet: 51500, bank: 0, gems: 0, xp: 0, level: 1, streak: 0, role: 'member', banned: false }
    return user
  } catch (err) {
    console.error('getOrCreateUser error:', err.message)
    return { phone, name: name || phone, wallet: 51500, bank: 0, gems: 0, xp: 0, level: 1, streak: 0, role: 'member', banned: false }
  }
}

async function updateUser(phone, updates) {
  phone = cleanPhone(phone)
  const defaults = { phone, name: phone, wallet: 51500, bank: 0, gems: 0, xp: 0, level: 1 }
  // Only apply defaults for fields NOT already present in `updates`,
  // otherwise Mongo throws "would create a conflict" (same path in $set + $setOnInsert)
  const setOnInsert = {}
  for (const key of Object.keys(defaults)) {
    if (!(key in updates)) setOnInsert[key] = defaults[key]
  }
  const u = await User.findOneAndUpdate(
    { phone },
    { $set: updates, $setOnInsert: setOnInsert },
    { new: true, upsert: true }
  ).lean()
  return u
}

// ── IP tracking (dual-account detection) ─────────────────────────────────
// Called by the portal on registration and on each web login / OTP transfer.
// Sets reg_ip on first call for a phone, always appends to ip_history.
// WA-only accounts (.reg/.link, never touching the portal) will simply
// never call this — that's expected, not an error.
async function recordUserIp(phone, ip) {
  phone = cleanPhone(phone)
  if (!phone || !ip) return null
  const existing = await User.findOne({ phone }).select('reg_ip').lean()
  const update = { $push: { ip_history: { ip, seenAt: new Date() } } }
  if (!existing || !existing.reg_ip) update.$set = { reg_ip: ip }
  return User.findOneAndUpdate({ phone }, update, { new: true, upsert: true, setDefaultsOnInsert: true }).lean()
}

// Other users who share `phone`'s reg_ip or any ip_history entry.
// Returns [] for accounts with no IP data at all (WA-only registration) —
// callers should treat that as "no IP signal", not as a clean bill of health.
async function findSharedIpUsers(phone) {
  phone = cleanPhone(phone)
  const user = await User.findOne({ phone }).lean()
  if (!user) return []
  const ips = new Set([user.reg_ip, ...(user.ip_history || []).map(h => h.ip)].filter(Boolean))
  if (!ips.size) return []
  const ipList = [...ips]
  const matches = await User.find({
    phone: { $ne: phone },
    $or: [
      { reg_ip: { $in: ipList } },
      { 'ip_history.ip': { $in: ipList } },
    ],
  }).select('phone name created_at').lean()
  return matches.map(m => ({
    phone: m.phone,
    name: m.name,
    createdAt: m.created_at || m.createdAt || null,
    regGapMinutes: (user.created_at || user.createdAt) && (m.created_at || m.createdAt)
      ? Math.round(Math.abs(new Date(m.created_at || m.createdAt) - new Date(user.created_at || user.createdAt)) / 60000)
      : null,
  }))
}

// ── Group functions ────────────────────────────────────────────────────────

async function getGroup(groupId) {
  return Group.findOne({ group_id: groupId }).lean()
}

async function getOrCreateGroup(groupId, name) {
  let g = await getGroup(groupId)
  if (!g) {
    try {
      const doc = await Group.create({ group_id: groupId, name: name || groupId })
      g = doc.toObject()
    } catch {
      g = await getGroup(groupId)
    }
  }
  return g
}

async function updateGroup(groupId, updates) {
  // upsert: true — callers rely on this creating the group doc if it doesn't
  // exist yet (not every caller does getOrCreateGroup first). Without this,
  // updates silently no-op on groups with no doc: no error, nothing saved.
  const g = await Group.findOneAndUpdate(
    { group_id: groupId },
    { $set: updates, $setOnInsert: { group_id: groupId } },
    { new: true, upsert: true }
  ).lean()
  return g
}

// ── Warning functions ──────────────────────────────────────────────────────

async function addWarning(phone, groupId, reason, byPhone) {
  phone = cleanPhone(phone); byPhone = cleanPhone(byPhone)
  const w = await Warning.create({ user_phone: phone, group_id: groupId, reason, by_phone: byPhone })
  return w.toObject()
}

async function getWarnings(phone, groupId) {
  phone = cleanPhone(phone)
  return Warning.find({ user_phone: phone, group_id: groupId }).lean()
}

async function resetWarnings(phone, groupId) {
  phone = cleanPhone(phone)
  await Warning.deleteMany({ user_phone: phone, group_id: groupId })
}

// ── AFK functions ──────────────────────────────────────────────────────────

async function setAFK(phone, reason) {
  phone = cleanPhone(phone)
  await AFK.findOneAndUpdate({ phone }, { reason, since: new Date(), mentions: 0 }, { upsert: true })
}

async function getAFK(phone) {
  phone = cleanPhone(phone)
  return AFK.findOne({ phone }).lean()
}

async function removeAFK(phone) {
  phone = cleanPhone(phone)
  await AFK.deleteOne({ phone })
}

async function incrementAFKMentions(phone) {
  phone = cleanPhone(phone)
  await AFK.findOneAndUpdate({ phone }, { $inc: { mentions: 1 } })
}

// ── Message logging ────────────────────────────────────────────────────────

async function logMessage(phone, groupId) {
  phone = cleanPhone(phone)
  await Message.create({ user_phone: phone, group_id: groupId })
}

async function getMessageCount(groupId, hours = 24) {
  const since = new Date(Date.now() - hours * 3600000)
  return Message.countDocuments({ group_id: groupId, created_at: { $gte: since } })
}

async function getActiveUsers(groupId, hours = 24) {
  const since = new Date(Date.now() - hours * 3600000)
  const docs  = await Message.find({ group_id: groupId, created_at: { $gte: since } }, 'user_phone').lean()
  return [...new Set(docs.map(d => d.user_phone))]
}

async function getTopUser(groupId, hours = 24) {
  const since = new Date(Date.now() - hours * 3600000)
  const docs  = await Message.find({ group_id: groupId, created_at: { $gte: since } }, 'user_phone').lean()
  if (!docs.length) return null
  const counts = {}
  for (const m of docs) counts[m.user_phone] = (counts[m.user_phone] || 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]
}

// ── Cooldown functions ─────────────────────────────────────────────────────

async function setCooldown(phone, command, seconds) {
  phone = cleanPhone(phone)
  const expires = new Date(Date.now() + seconds * 1000)
  await Cooldown.findOneAndUpdate({ phone, command }, { expires_at: expires }, { upsert: true })
}

async function getCooldown(phone, command) {
  phone = cleanPhone(phone)
  const doc = await Cooldown.findOne({ phone, command }).lean()
  if (!doc) return 0
  const remaining = new Date(doc.expires_at).getTime() - Date.now()
  return remaining > 0 ? remaining : 0
}

// ── Daily usage counters ────────────────────────────────────────────────────
function todayKey() { return new Date().toISOString().slice(0, 10) } // UTC YYYY-MM-DD

async function getDailyUsage(phone, command) {
  phone = cleanPhone(phone)
  const doc = await DailyUsage.findOne({ phone, command, date: todayKey() }).lean()
  return doc?.count || 0
}

async function incrementDailyUsage(phone, command) {
  phone = cleanPhone(phone)
  const doc = await DailyUsage.findOneAndUpdate(
    { phone, command, date: todayKey() },
    { $inc: { count: 1 } },
    { upsert: true, new: true }
  ).lean()
  return doc.count
}

function msUntilNextUtcMidnight() {
  const now = new Date()
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return next.getTime() - now.getTime()
}

// ── Inventory functions ────────────────────────────────────────────────────

async function getInventory(phone) {
  phone = cleanPhone(phone)
  return Inventory.find({ phone }).lean()
}

async function addItem(phone, item, qty = 1) {
  phone = cleanPhone(phone)
  await Inventory.findOneAndUpdate(
    { phone, item },
    { $inc: { quantity: qty } },
    { upsert: true }
  )
}

async function removeItem(phone, item, qty = 1) {
  phone = cleanPhone(phone)
  const doc = await Inventory.findOne({ phone, item }).lean()
  if (!doc) return false
  if (doc.quantity <= qty) {
    await Inventory.deleteOne({ phone, item })
  } else {
    await Inventory.findOneAndUpdate({ phone, item }, { $inc: { quantity: -qty } })
  }
  return true
}

// ── Quest system functions ─────────────────────────────────────────────────
// Uses the same setCooldown/getCooldown pair as everything else for the
// .quest search cooldown (command key: 'queststudy').

async function getQuestBag(phone) {
  phone = cleanPhone(phone)
  return QuestBag.find({ phone }).lean()
}

async function addQuestItem(phone, item, qty = 1) {
  phone = cleanPhone(phone)
  await QuestBag.findOneAndUpdate(
    { phone, item },
    { $inc: { quantity: qty } },
    { upsert: true }
  )
}

async function removeQuestItem(phone, item, qty = 1) {
  phone = cleanPhone(phone)
  const doc = await QuestBag.findOne({ phone, item }).lean()
  if (!doc || doc.quantity < qty) return false
  if (doc.quantity <= qty) {
    await QuestBag.deleteOne({ phone, item })
  } else {
    await QuestBag.findOneAndUpdate({ phone, item }, { $inc: { quantity: -qty } })
  }
  return true
}

async function getQuestProgress(phone) {
  phone = cleanPhone(phone)
  let doc = await QuestProgress.findOne({ phone }).lean()
  if (!doc) {
    try {
      const created = await QuestProgress.create({ phone })
      doc = created.toObject()
    } catch (err) {
      if (err.code === 11000) doc = await QuestProgress.findOne({ phone }).lean()
      else throw err
    }
  }
  return doc
}

async function updateQuestProgress(phone, updates) {
  phone = cleanPhone(phone)
  return QuestProgress.findOneAndUpdate(
    { phone },
    { $set: updates },
    { new: true, upsert: true }
  ).lean()
}

// ── Leaderboard ────────────────────────────────────────────────────────────

async function getLeaderboard(limit = 10) {
  return User.find({}).sort({ xp: -1, level: -1 }).limit(limit).lean()
}

// Lightweight rank lookup — avoids pulling the whole users collection
// (including embedded base64 profile_pp/profile_bg blobs) just to find
// one user's position. Two small indexed queries instead of one giant one.
async function getUserRank(phone) {
  phone = cleanPhone(phone)
  const u = await User.findOne({ phone }).select('xp level').lean()
  if (!u) return null
  const xp    = u.xp || 0
  const level = u.level || 1
  const higher = await User.countDocuments({
    $or: [
      { xp: { $gt: xp } },
      { xp: xp, level: { $gt: level } },
    ],
  })
  return higher + 1
}

async function getRichList(limit = 10) {
  return User.find({}).sort({ bank: -1, wallet: -1 }).limit(limit).lean()
}

async function getUserCount() {
  return User.countDocuments()
}

async function getGroupCount() {
  return Group.countDocuments()
}

// ── Card functions ─────────────────────────────────────────────────────────

async function addCard(name, tier, series, price, imageUrl, rarity, uploadedBy) {
  const c = await Card.create({ name, tier, series, price, image_url: imageUrl, rarity, uploaded_by: uploadedBy })
  return c.toObject()
}

async function getCards(filters = {}) {
  const query = {}
  if (filters.tier)   query.tier   = filters.tier
  if (filters.series) query.series = new RegExp(filters.series, 'i')
  if (filters.name)   query.name   = new RegExp(filters.name, 'i')
  return Card.find(query).limit(50).lean()
}

async function getCard(id) {
  return Card.findById(id).lean()
}

async function getUserCards(phone) {
  phone = cleanPhone(phone)
  return UserCard.find({ phone }).populate('card_id').sort({ in_deck: -1, createdAt: 1 }).lean()
}

async function getUserCardCount(phone) {
  phone = cleanPhone(phone)
  return UserCard.countDocuments({ phone })
}

async function assignCard(phone, cardId, value) {
  phone = cleanPhone(phone)
  const uc = await UserCard.create({ phone, card_id: cardId, value: value || 0 })
  return uc.toObject()
}

async function addUserCard(phone, cardId, value) {
  return assignCard(phone, cardId, value)
}

async function deleteUserCardById(rowId) {
  await UserCard.deleteOne({ _id: rowId })
}

async function updateUserCardById(rowId, fields) {
  await UserCard.updateOne({ _id: rowId }, { $set: fields })
}

// ── Transfer logging (dual-account detection) ────────────────────────────
// Called by .cgconfirm after a card give completes successfully.
async function logCardTransfer(fromPhone, toPhone, cardId, cardName) {
  fromPhone = cleanPhone(fromPhone)
  toPhone   = cleanPhone(toPhone)
  try {
    const doc = await TransferLog.create({ from_phone: fromPhone, to_phone: toPhone, card_id: cardId, card_name: cardName })
    return doc.toObject()
  } catch (err) {
    console.error('logCardTransfer error:', err.message)
    return null
  }
}

// Every counterparty `phone` has ever sent to / received from, with counts
// each direction — lets .dual spot one-way draining (sentCount:0,
// receivedCount:N = classic alt-feeding-main or main-feeding-alt pattern).
async function getTransferPartners(phone) {
  phone = cleanPhone(phone)
  const [sent, received] = await Promise.all([
    TransferLog.aggregate([{ $match: { from_phone: phone } }, { $group: { _id: '$to_phone', count: { $sum: 1 } } }]),
    TransferLog.aggregate([{ $match: { to_phone: phone } }, { $group: { _id: '$from_phone', count: { $sum: 1 } } }]),
  ])
  const map = new Map()
  for (const s of sent) map.set(s._id, { phone: s._id, sentCount: s.count, receivedCount: 0 })
  for (const r of received) {
    const e = map.get(r._id) || { phone: r._id, sentCount: 0, receivedCount: 0 }
    e.receivedCount = r.count
    map.set(r._id, e)
  }
  return [...map.values()]
}

async function getCardOwners(externalId) {
  if (!externalId) return []
  // external_id on Card stores the full image URL; find Card first, then find its UserCards
  const card = await Card.findOne({ external_id: externalId }).lean()
  if (!card) return []
  return UserCard.find({ card_id: card._id }).lean()
}

const RARITY_BY_TIER = {
  C: 'Common', R: 'Common', SR: 'Kinda Common', SSR: 'Rare',
  T1: 'Common', T2: 'Common', T3: 'Kinda Common', T4: 'Rare', T5: 'Rare', T6: 'Super Rare',
  TS: 'Ultra Rare / Legendary', UR: 'Ultra Rare / Legendary',
}

async function getOrCreateShoobCard(shoobId, name, tier, series, imageUrl, price) {
  if (shoobId) {
    const existing = await Card.findOne({ external_id: shoobId }).lean()
    if (existing) return existing
  }
  if (imageUrl) {
    const byUrl = await Card.findOne({ image_url: imageUrl }).lean()
    if (byUrl) return byUrl
  }
  const base = {
    name: name || 'Unknown',
    tier: tier || 'T1',
    series: series || 'Unknown Series',
    price: price || 17500,
    image_url: imageUrl || null,
    rarity: RARITY_BY_TIER[tier] || 'Common',
    uploaded_by: 'system',
    external_id: shoobId || undefined,
  }
  try {
    const c = await Card.create(base)
    return c.toObject()
  } catch (err) {
    console.error('getOrCreateShoobCard error:', err.message)
    return null
  }
}

// ── Pokémon functions ──────────────────────────────────────────────────────

async function getUserPokemon(phone) {
  phone = cleanPhone(phone)
  return UserPokemon.find({ phone }).sort({ in_party: -1, slot: 1 }).lean()
}

// Lightweight count-only lookup for places (like .p) that only need the
// numbers, not the full Pokémon documents.
async function getUserPokemonStats(phone) {
  phone = cleanPhone(phone)
  const [total, party] = await Promise.all([
    UserPokemon.countDocuments({ phone }),
    UserPokemon.countDocuments({ phone, in_party: true }),
  ])
  return { total, party }
}

async function addPokemon(phone, pokemonData) {
  phone = cleanPhone(phone)
  const p = await UserPokemon.create({ phone, ...pokemonData })
  return p.toObject()
}

async function updatePokemon(id, updates) {
  const p = await UserPokemon.findByIdAndUpdate(id, { $set: updates }, { new: true }).lean()
  return p
}

// Permanently removes a Pokémon (.release). Unlike updatePokemon, this is a
// hard delete -- the document is gone, so callers don't need to filter out
// a "released" flag anywhere else.
async function deletePokemon(id) {
  return UserPokemon.findByIdAndDelete(id).lean().catch(() => null)
}

// Bumps a Pokémon's friendship by `amount`, clamped to [0, 255]. Reads the
// current value first so callers don't need to know it in advance (e.g.
// .train, battle wins, .use on an item) -- just call with a positive delta.
async function addFriendship(id, amount) {
  const current = await UserPokemon.findById(id).select('friendship').lean()
  if (!current) return null
  const next = Math.max(0, Math.min(255, (current.friendship || 0) + amount))
  const p = await UserPokemon.findByIdAndUpdate(id, { $set: { friendship: next } }, { new: true }).lean()
  return p
}

// ── Card-spawn group functions ──────────────────────────────────────────────

// Toggle auto card-spawn for a group. Resets the schedule when enabling.
async function setGroupCardSpawn(groupId, enabled) {
  await getOrCreateGroup(groupId)
  const update = { cardspawn_enabled: enabled }
  if (enabled) {
    // Schedule first spawn 30–60 min from now
    const delay = (30 + Math.floor(Math.random() * 30)) * 60 * 1000
    update.cardspawn_next = new Date(Date.now() + delay)
    update.cardspawn_today = 0
    update.cardspawn_date  = new Date().toISOString().slice(0, 10)
  }
  return Group.findOneAndUpdate({ group_id: groupId }, { $set: update }, { new: true }).lean()
}

// Called each time a group message arrives. Returns true if a spawn should fire NOW.
// Spawn cadence is a flat 30–60 minute random window with no daily cap — the only
// gate beyond timing is "one active spawn at a time", which cards.js enforces.
async function tickCardSpawn(groupId) {
  const g = await Group.findOne({ group_id: groupId }).lean()
  if (!g || !g.cardspawn_enabled) return false

  const nextSpawn = g.cardspawn_next ? new Date(g.cardspawn_next) : null
  if (!nextSpawn || Date.now() < nextSpawn.getTime()) return false

  // It's time to spawn — schedule the next window (30–60 min out)
  const today = new Date().toISOString().slice(0, 10)
  const todayCount = g.cardspawn_date === today ? (g.cardspawn_today || 0) : 0
  const delay = (30 + Math.floor(Math.random() * 30)) * 60 * 1000
  await Group.findOneAndUpdate(
    { group_id: groupId },
    { $set: {
      cardspawn_today: todayCount + 1,
      cardspawn_date:  today,
      cardspawn_next:  new Date(Date.now() + delay),
    } }
  )
  return true
}

// ── AI persona functions ────────────────────────────────────────────────────

// Returns the singleton AI persona document (creates it if missing).
async function getAiPersona() {
  let p = await AiBotPersona.findOne({ singleton: 'main' }).lean()
  if (!p) {
    try { p = (await AiBotPersona.create({ singleton: 'main' })).toObject() } catch { p = await AiBotPersona.findOne({ singleton: 'main' }).lean() }
  }
  return p
}

async function setAiPersonaName(name) {
  return AiBotPersona.findOneAndUpdate(
    { singleton: 'main' },
    { $set: { name: name.trim() } },
    { new: true, upsert: true }
  ).lean()
}

async function addAiPersonaFact(fact) {
  return AiBotPersona.findOneAndUpdate(
    { singleton: 'main' },
    { $addToSet: { facts: fact.trim() } },
    { new: true, upsert: true }
  ).lean()
}

async function removeAiPersonaFact(index) {
  const p = await AiBotPersona.findOne({ singleton: 'main' }).lean()
  if (!p || !p.facts?.length) return null
  const facts = [...p.facts]
  facts.splice(index, 1)
  return AiBotPersona.findOneAndUpdate(
    { singleton: 'main' },
    { $set: { facts } },
    { new: true }
  ).lean()
}

async function clearAiPersonaFacts() {
  return AiBotPersona.findOneAndUpdate(
    { singleton: 'main' },
    { $set: { facts: [] } },
    { new: true, upsert: true }
  ).lean()
}

// Returns up to `limit` distinct trainers who own a Pokémon species by its PokeAPI id.
// Joins with the User collection to resolve display names.
async function getPokemonOwnersBySpeciesId(pokemonId, limit = 5) {
  if (!pokemonId) return []
  // Get distinct phones that own this species
  const docs = await UserPokemon.find({ pokemon_id: Number(pokemonId) }, 'phone').lean()
  const phones = [...new Set(docs.map(d => cleanPhone(d.phone)))].slice(0, limit)
  if (!phones.length) return []
  // Batch-fetch user names
  const users = await User.find({ phone: { $in: phones } }, 'phone name').lean()
  const nameMap = {}
  for (const u of users) nameMap[u.phone] = u.name || u.phone
  return phones.map(p => ({ phone: p, name: nameMap[p] || p }))
}

// ── Game functions ─────────────────────────────────────────────────────────

async function getGame(groupId, gameType) {
  return Game.findOne({ group_id: groupId, game_type: gameType, active: true }).lean()
}

async function createGame(groupId, gameType, players, state) {
  const g = await Game.create({ group_id: groupId, game_type: gameType, players, state })
  return g.toObject()
}

async function updateGame(id, updates) {
  const g = await Game.findByIdAndUpdate(id, { $set: updates }, { new: true }).lean()
  return g
}

async function endGame(id) {
  await Game.findByIdAndUpdate(id, { $set: { active: false } })
}

// ── Summer token functions ─────────────────────────────────────────────────

async function getSummerTokens(phone) {
  phone = cleanPhone(phone)
  return SummerToken.findOne({ phone }).lean()
}

async function setSummerTokens(phone, tokens) {
  phone = cleanPhone(phone)
  await SummerToken.findOneAndUpdate(
    { phone },
    { tokens, last_claimed: new Date() },
    { upsert: true }
  )
}

async function getSummerLeaderboard(limit = 10) {
  return SummerToken.find({}).sort({ tokens: -1 }).limit(limit).lean()
}

// ── Guild functions ────────────────────────────────────────────────────────

async function getGuild(name) {
  return Guild.findOne({ name: new RegExp(`^${name}$`, 'i') }).lean()
}
const getGuildByName = getGuild

async function getGuildByMember(phone) {
  phone = cleanPhone(phone)
  const member = await GuildMember.findOne({ phone }).lean()
  if (!member) return null
  const guild = await Guild.findById(member.guild_id).lean()
  if (!guild) return null
  const liveCount = await GuildMember.countDocuments({ guild_id: member.guild_id })
  return { ...guild, member_count: liveCount, guild_id: member.guild_id, is_leader: member.is_leader }
}
const getUserGuild = getGuildByMember

async function createGuild(name, ownerPhone) {
  ownerPhone = cleanPhone(ownerPhone)
  const existing = await getGuild(name)
  if (existing) return null
  const guild = await Guild.create({ name, leader_phone: ownerPhone, member_count: 1 })
  await GuildMember.create({ guild_id: guild._id, phone: ownerPhone, is_leader: true })
  return guild.toObject()
}

async function joinGuild(phone, guildId) {
  phone = cleanPhone(phone)
  try {
    await GuildMember.create({ guild_id: guildId, phone, is_leader: false })
    await Guild.findByIdAndUpdate(guildId, { $inc: { member_count: 1 } })
    return true
  } catch { return false }
}

async function leaveGuild(phone, guildId) {
  phone = cleanPhone(phone)
  await GuildMember.deleteOne({ phone, guild_id: guildId })
  await Guild.findByIdAndUpdate(guildId, { $inc: { member_count: -1 } })
}

async function updateGuild(id, updates) {
  return Guild.findByIdAndUpdate(id, { $set: updates }, { new: true }).lean()
}

async function deleteGuild(id) {
  await GuildMember.deleteMany({ guild_id: id })
  await Guild.findByIdAndDelete(id)
}
const disbandGuild = deleteGuild

async function getGuildMembersList(guildId) {
  const members = await GuildMember.find({ guild_id: guildId }).lean()
  const users = await User.find({ phone: { $in: members.map(m => m.phone) } }, 'phone name').lean()
  const nameByPhone = Object.fromEntries(users.map(u => [u.phone, u.name]))
  return members.map(m => ({ phone: m.phone, name: nameByPhone[m.phone] || m.phone, is_leader: m.is_leader }))
}

async function getAllGuilds() {
  return Guild.find({}).sort({ createdAt: -1 }).lean()
}
const listGuilds = getAllGuilds

// ── Guild XP / Leveling ─────────────────────────────────────────────────────
// Simple escalating curve: level N requires N * 3000 cumulative XP.
function xpNeededForGuildLevel(level) { return level * 3000 }

async function addGuildXp(guildId, amount) {
  const guild = await Guild.findById(guildId)
  if (!guild) return null
  const oldLevel = guild.level || 1
  guild.xp = (guild.xp || 0) + amount
  let newLevel = oldLevel
  while (guild.xp >= xpNeededForGuildLevel(newLevel)) {
    guild.xp -= xpNeededForGuildLevel(newLevel)
    newLevel++
  }
  guild.level = newLevel
  await guild.save()
  return { guild: guild.toObject(), oldLevel, newLevel, leveledUp: newLevel > oldLevel }
}

// ── Guild Expedition functions ──────────────────────────────────────────────

async function getGuildExpedition(guildId) {
  return GuildExpedition.findOne({ guild_id: guildId }).lean()
}

async function startGuildExpedition(guildId, fields) {
  const doc = await GuildExpedition.findOneAndUpdate(
    { guild_id: guildId },
    {
      $set: {
        route_id: fields.route_id,
        progress: 0,
        target: fields.target,
        battles_done: 0, battles_target: fields.battles_target,
        pokemon_found: 0, pokemon_target: fields.pokemon_target,
        loot_found: 0, loot_target: fields.loot_target,
        contributors: [],
        boss_spawned: false, boss_defeated: false, boss_name: '', boss_hp: 0, boss_max_hp: 0,
        weather: fields.weather, weather_emoji: fields.weather_emoji, temperature: fields.temperature,
        started_at: new Date(),
        expires_at: new Date(Date.now() + (fields.durationMs || 24 * 3600000)),
      },
    },
    { upsert: true, new: true }
  ).lean()
  return doc
}

async function addExpeditionContribution(guildId, phone, name, points, type) {
  phone = cleanPhone(phone)
  const inc = { progress: points }
  if (type === 'battle') inc.battles_done = 1
  if (type === 'pokemon') inc.pokemon_found = 1
  if (type === 'loot') inc.loot_found = 1

  let doc = await GuildExpedition.findOneAndUpdate(
    { guild_id: guildId, 'contributors.phone': phone },
    { $inc: { ...inc, 'contributors.$.points': points } },
    { new: true }
  )
  if (!doc) {
    doc = await GuildExpedition.findOneAndUpdate(
      { guild_id: guildId },
      { $inc: inc, $push: { contributors: { phone, name, points } } },
      { new: true, upsert: true }
    )
  }
  return doc.toObject()
}

async function setExpeditionBoss(guildId, { name, emoji, hp }) {
  return GuildExpedition.findOneAndUpdate(
    { guild_id: guildId },
    { $set: { boss_spawned: true, boss_name: name, boss_emoji: emoji, boss_hp: hp, boss_max_hp: hp, boss_defeated: false } },
    { new: true }
  ).lean()
}

async function damageExpeditionBoss(guildId, dmg) {
  const exped = await GuildExpedition.findOne({ guild_id: guildId })
  if (!exped || !exped.boss_spawned) return null
  exped.boss_hp = Math.max(0, exped.boss_hp - dmg)
  if (exped.boss_hp <= 0) exped.boss_defeated = true
  await exped.save()
  return exped.toObject()
}

// ── Blacklist functions ────────────────────────────────────────────────────

async function getBlacklist(groupId) {
  const docs = await Blacklist.find({ group_id: groupId }).lean()
  return docs.map(d => d.word)
}

async function addBlacklist(groupId, word) {
  await Blacklist.findOneAndUpdate({ group_id: groupId, word }, {}, { upsert: true })
}

async function removeBlacklist(groupId, word) {
  await Blacklist.deleteOne({ group_id: groupId, word })
}

// ── Staff / moderation ─────────────────────────────────────────────────────

async function getMods() {
  return User.find({ role: { $in: ['owner', 'co_owner', 'mod', 'guardian', 'recruit'] } }, 'phone name role').lean()
}

async function getBannedUsers() {
  return User.find({ banned: true }, 'phone name').lean()
}

// ── Disabled commands ──────────────────────────────────────────────────────

async function getDisabledCommands() {
  return DisabledCommand.find({}).lean()
}

async function disableCommand(cmd, reason) {
  await DisabledCommand.findOneAndUpdate({ command: cmd }, { reason }, { upsert: true })
}

async function enableCommand(cmd) {
  await DisabledCommand.deleteOne({ command: cmd })
}

// ── Suspension (stub - uses MongoDB) ──────────────────────────────────────
// Kept for backward compat with index.js suspension check
const suspensionSchema = new mongoose.Schema({
  phone:           { type: String, unique: true },
  reason:          String,
  suspended_until: Date,
  suspended_by:    String,
}, { timestamps: true })
const Suspension = mongoose.model('Suspension', suspensionSchema)

async function getSuspension(phone) {
  phone = cleanPhone(phone)
  const doc = await Suspension.findOne({ phone }).lean()
  if (!doc) return null
  if (new Date(doc.suspended_until) < new Date()) {
    await Suspension.deleteOne({ phone })
    return null
  }
  return doc
}

async function addSuspension(phone, reason, hoursOrDate, by) {
  phone = cleanPhone(phone)
  const until = hoursOrDate instanceof Date ? hoursOrDate : new Date(Date.now() + hoursOrDate * 3600000)
  await Suspension.findOneAndUpdate({ phone }, { reason, suspended_until: until, suspended_by: by }, { upsert: true })
}

async function removeSuspension(phone) {
  phone = cleanPhone(phone)
  await Suspension.deleteOne({ phone })
}

async function getSuspensions() {
  return Suspension.find({}).lean()
}

// ── Monkey-patch: provide a `supabase`-compatible shim for any old references
// This avoids crashes in code that still calls db.supabase.from(...)
const supabase = {
  from: () => ({
    select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }), data: null, error: null }) }),
    insert: () => ({ select: () => ({ single: async () => ({ data: null, error: null }) }) }),
    update: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: null, error: null }) }) }) }),
    delete: () => ({ eq: () => ({}) }),
    upsert: () => ({ onConflict: () => ({}) }),
  }),
}

// ── Batch owner count lookup ───────────────────────────────────────────────
async function getOwnerCountsBatch(externalIds) {
  if (!externalIds || !externalIds.length) return {}
  try {
    const cards = await Card.find({ external_id: { $in: externalIds } }).lean()
    if (!cards.length) return {}
    const cardIdMap = {}
    const idToExternal = {}
    for (const c of cards) {
      cardIdMap[c.external_id]       = c._id
      idToExternal[String(c._id)]   = c.external_id
    }
    const counts = await UserCard.aggregate([
      { $match: { card_id: { $in: cards.map(c => c._id) } } },
      { $group: { _id: '$card_id', count: { $sum: 1 } } },
    ])
    const result = {}
    for (const { _id, count } of counts) {
      const extId = idToExternal[String(_id)]
      if (extId) result[extId] = count
    }
    return result
  } catch (err) {
    console.error('getOwnerCountsBatch error:', err.message)
    return {}
  }
}

// ── Get card by external_id ────────────────────────────────────────────────
async function getCardByExternalId(externalId) {
  try {
    return Card.findOne({ external_id: externalId }).lean()
  } catch { return null }
}

// ── Loan functions ─────────────────────────────────────────────────────────

const LOAN_TIERS = {
  Bronze: { max: 5000,   interest: 0.10 },
  Silver: { max: 15000,  interest: 0.08 },
  Gold:   { max: 50000,  interest: 0.06 },
  Shadow: { max: 150000, interest: 0.04 },
}

function getLoanTierForLevel(level) {
  if (level >= 50) return 'Shadow'
  if (level >= 25) return 'Gold'
  if (level >= 10) return 'Silver'
  return 'Bronze'
}

async function getLoan(phone) {
  phone = cleanPhone(phone)
  return Loan.findOne({ phone }).lean()
}

async function createLoan(phone, amount, tier) {
  phone = cleanPhone(phone)
  const tierData = LOAN_TIERS[tier] || LOAN_TIERS.Bronze
  const interest  = tierData.interest
  const total_due = Math.ceil(amount * (1 + interest))
  const due_date  = new Date(Date.now() + 7 * 24 * 3600000)
  const doc = await Loan.findOneAndUpdate(
    { phone },
    { amount, interest, total_due, tier, issued_at: new Date(), due_date },
    { upsert: true, new: true }
  )
  return doc.toObject()
}

async function repayLoan(phone, amount) {
  phone = cleanPhone(phone)
  const loan = await Loan.findOne({ phone }).lean()
  if (!loan) return null
  const remaining = loan.total_due - amount
  if (remaining <= 0) {
    await Loan.deleteOne({ phone })
    return { paid: true, overpay: Math.abs(remaining) }
  }
  await Loan.findOneAndUpdate({ phone }, { total_due: remaining })
  return { paid: false, remaining }
}

async function deleteLoan(phone) {
  phone = cleanPhone(phone)
  await Loan.deleteOne({ phone })
}

// ── Per-user mute within a group (stored in group doc) ────────────────────
// durationMs omitted/falsy → muted indefinitely until .unmute.
async function addMutedUser(groupId, phone, durationMs) {
  phone = cleanPhone(phone)
  const until = durationMs ? new Date(Date.now() + durationMs) : null
  // Drop any existing entry for this phone first so re-muting replaces the
  // old expiry instead of leaving a stale duplicate entry behind.
  await Group.findOneAndUpdate(
    { group_id: groupId },
    { $pull: { muted_users: { phone } } },
    { upsert: true }
  )
  await Group.findOneAndUpdate(
    { group_id: groupId },
    { $push: { muted_users: { phone, until } } },
    { upsert: true }
  )
}

async function removeMutedUser(groupId, phone) {
  await Group.findOneAndUpdate(
    { group_id: groupId },
    { $pull: { muted_users: { phone: cleanPhone(phone) } } }
  )
}

// Checks whether a user is currently muted in a group, lazily clearing the
// entry if its duration has already expired.
async function isUserMuted(groupId, phone) {
  phone = cleanPhone(phone)
  const group = await Group.findOne({ group_id: groupId }).lean()
  const entry = (group?.muted_users || []).find(m => m.phone === phone)
  if (!entry) return false
  if (entry.until && new Date(entry.until) <= new Date()) {
    await Group.findOneAndUpdate(
      { group_id: groupId },
      { $pull: { muted_users: { phone } } }
    ).catch(() => {})
    return false
  }
  return true
}

async function deleteAllUsers() {
  const result = await User.deleteMany({})
  return result.deletedCount
}

// ── .resetallusers CONFIRM — full clean slate ───────────────────────────────
// Wipes every collection that holds per-user data: profiles, Pokémon, card
// ownership (not the card catalog itself), warnings, cooldowns, inventory,
// AFK status, suspensions, guilds/guild membership, loans, message logs,
// summer tokens, pending WA-link OTPs, and resets aggregate economy stats.
// Does NOT touch: Group settings, the Card catalog, Frames, DisabledCommand
// config, PairedBot infra, AiBotPersona, or active Game sessions — these are
// bot/group configuration and shared assets, not user data.
async function deleteAllUserData() {
  const [
    users, pokemon, cards, warnings, afk, cooldowns, inventory,
    tokens, guildMembers, guilds, loans, suspensions, messages, otps, econ,
  ] = await Promise.all([
    User.deleteMany({}),
    UserPokemon.deleteMany({}),
    UserCard.deleteMany({}),
    Warning.deleteMany({}),
    AFK.deleteMany({}),
    Cooldown.deleteMany({}),
    Inventory.deleteMany({}),
    SummerToken.deleteMany({}),
    GuildMember.deleteMany({}),
    Guild.deleteMany({}),
    Loan.deleteMany({}),
    Suspension.deleteMany({}),
    Message.deleteMany({}),
    WaLinkOtp.deleteMany({}),
    EconStats.deleteMany({}),
  ])

  return {
    users:        users.deletedCount,
    pokemon:      pokemon.deletedCount,
    cards:        cards.deletedCount,
    warnings:     warnings.deletedCount,
    afk:          afk.deletedCount,
    cooldowns:    cooldowns.deletedCount,
    inventory:    inventory.deletedCount,
    tokens:       tokens.deletedCount,
    guildMembers: guildMembers.deletedCount,
    guilds:       guilds.deletedCount,
    loans:        loans.deletedCount,
    suspensions:  suspensions.deletedCount,
    messages:     messages.deletedCount,
    otps:         otps.deletedCount,
    econStats:    econ.deletedCount,
  }
}

// ── .wipedatabase CONFIRM — total, unrecoverable nuke ───────────────────────
// Unlike deleteAllUserData() above (which preserves Group settings, the Card
// catalog, Frames, DisabledCommand config, PairedBot infra, and AiBotPersona
// on purpose), this empties EVERY collection registered on this connection —
// users, wallets, RPG progress, inventory, Pokémon, cards owned AND the card
// catalog itself, guilds, loans, land/business/property/vehicle assets,
// stock holdings, market state, auctions, trades, lottery pot, group
// settings, frames, paired bots, AI persona, disabled-command config, the
// lot. There is no undo. Whoever calls this needs their own confirmation
// gate (owner-only, "type CONFIRM" style) BEFORE calling this function —
// this function itself does not ask twice.
async function wipeEntireDatabase() {
  const modelNames = mongoose.modelNames()
  const results = {}

  await Promise.all(modelNames.map(async (name) => {
    try {
      const Model = mongoose.model(name)
      const res = await Model.deleteMany({})
      results[name] = res.deletedCount
    } catch (err) {
      results[name] = `error: ${err.message}`
    }
  }))

  // Card catalog and lottery/market singletons are gone too now — if you
  // want the card catalog back, call seedAllCards() again after this.
  return results
}

// ── Per-group disabled commands ────────────────────────────────────────────
async function getGroupDisabledCmds(groupJid) {
  const g = await Group.findOne({ group_id: groupJid }).lean()
  return g?.disabled_cmds || []
}

async function setGroupDisabledCmds(groupJid, cmds) {
  await Group.findOneAndUpdate(
    { group_id: groupJid },
    { disabled_cmds: cmds },
    { upsert: true }
  )
}

// ── Get all staff members ──────────────────────────────────────────────────
async function getAllStaff() {
  return User.find({ role: { $nin: ['member', null, ''] } }).lean()
}

// ── WA ↔ Web linking ──────────────────────────────────────────────────────

const waLinkOtpSchema = new mongoose.Schema({
  jid:       { type: String, required: true, unique: true },
  phone:     { type: String, required: true },
  otp:       { type: String, required: true },
  expiresAt: { type: Date, required: true },
})
waLinkOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
const WaLinkOtp = mongoose.model('WaLinkOtp', waLinkOtpSchema)

// Normalize a JID to its bare id so :device suffixes / domain differences
// between messages can't make .reg and .link look up different records.
const bareId = j => String(j || '').split('@')[0].split(':')[0]

async function requestWaLink(senderJid, phone) {
  const cleanedPhone = cleanPhone(phone)
  if (!cleanedPhone || cleanedPhone.length < 7) throw new Error('Invalid phone number. Include country code, no + or spaces.')
  const otp = Math.floor(100000 + Math.random() * 900000).toString()
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000)
  console.log('[requestWaLink] senderJid:', senderJid, '| key:', bareId(senderJid), '| phone:', cleanedPhone)
  await WaLinkOtp.findOneAndUpdate(
    { jid: bareId(senderJid) },
    { jid: bareId(senderJid), phone: cleanedPhone, otp, expiresAt },
    { upsert: true, new: true }
  )
  return otp
}

async function verifyAndLinkJid(senderJid, otp) {
  console.log('[verifyAndLinkJid] ── START ─────────────────────')
  console.log('[verifyAndLinkJid] senderJid:', senderJid, '| otp:', otp)
  console.log('[verifyAndLinkJid] Querying WaLinkOtp WHERE jid =', senderJid)

  const record = await WaLinkOtp.findOne({ jid: bareId(senderJid) }).lean()
  console.log('[verifyAndLinkJid] OTP record found:', record ? JSON.stringify(record) : 'NULL — no pending request')

  if (!record) throw new Error('No pending link request. Use .reg <phone> first.')
  if (new Date() > record.expiresAt) throw new Error('OTP expired. Use .reg <phone> again.')
  if (record.otp !== String(otp).trim()) {
    console.log('[verifyAndLinkJid] OTP MISMATCH: expected', record.otp, 'got', String(otp).trim())
    throw new Error('Incorrect OTP. Try again.')
  }

  const phone = record.phone
  await WaLinkOtp.deleteOne({ jid: bareId(senderJid) })
  console.log('[verifyAndLinkJid] OTP verified. Target phone:', phone)

  // Find master record (by phone = web-registered user)
  let master = await User.findOne({ phone }).lean()
  console.log('[verifyAndLinkJid] Querying User WHERE phone =', phone)
  console.log('[verifyAndLinkJid] master record:', master ? `_id=${master._id} name=${master.name}` : 'NULL')

  // Find duplicate (bot-created record for this WA number, different phone stored)
  const senderPhone = cleanPhone(senderJid)
  let duplicate = null
  if (senderPhone && senderPhone !== phone) {
    duplicate = await User.findOne({ phone: senderPhone }).lean()
    console.log('[verifyAndLinkJid] Querying duplicate WHERE phone =', senderPhone, '→', duplicate ? `_id=${duplicate._id}` : 'NULL')
  } else {
    console.log('[verifyAndLinkJid] senderPhone === target phone, no duplicate lookup needed')
  }

  if (!master) {
    const created = await User.create({ phone, jid: senderJid, name: duplicate?.name || phone })
    master = created.toObject()
    console.log('[verifyAndLinkJid] Created new master row _id:', master._id)
  } else {
    await User.updateOne({ phone }, { $set: { jid: senderJid } })
    console.log('[verifyAndLinkJid] Linked jid to existing master _id:', master._id)
  }

  // Merge duplicate bot record into master + migrate all linked collections
  if (duplicate && String(duplicate._id) !== String(master._id)) {
    const merge = {}
    // Take the higher stat from each account (bot is where most activity happens)
    if ((duplicate.xp || 0) > (master.xp || 0))         merge.xp      = duplicate.xp
    if ((duplicate.level || 1) > (master.level || 1))   merge.level   = duplicate.level
    if ((duplicate.wallet || 0) > (master.wallet || 0)) merge.wallet  = duplicate.wallet
    if ((duplicate.bank || 0) > (master.bank || 0))     merge.bank    = duplicate.bank
    if ((duplicate.gems || 0) > (master.gems || 0))     merge.gems    = duplicate.gems
    if ((duplicate.streak || 0) > (master.streak || 0)) merge.streak  = duplicate.streak
    if ((duplicate.pokemon_wins || 0) > (master.pokemon_wins || 0)) merge.pokemon_wins = duplicate.pokemon_wins
    if ((duplicate.pokemon_losses || 0) > (master.pokemon_losses || 0)) merge.pokemon_losses = duplicate.pokemon_losses
    if (duplicate.name && duplicate.name !== duplicate.phone && (!master.name || master.name === master.phone)) {
      merge.name = duplicate.name
    }
    console.log('[verifyAndLinkJid] Merging duplicate _id:', duplicate._id, '→ merge fields:', JSON.stringify(merge))
    if (Object.keys(merge).length) await User.updateOne({ phone }, { $set: merge })

    // ── Migrate all phone-keyed data from duplicate → master ─────────────
    const dupPhone = duplicate.phone
    const [ucRes, upRes, invRes] = await Promise.all([
      UserCard.updateMany({ phone: dupPhone }, { $set: { phone } }),
      UserPokemon.updateMany({ phone: dupPhone }, { $set: { phone } }),
      Inventory.updateMany({ phone: dupPhone }, { $set: { phone } }),
    ])
    console.log(`[verifyAndLinkJid] Migrated: UserCards=${ucRes.modifiedCount} Pokemon=${upRes.modifiedCount} Inventory=${invRes.modifiedCount}`)

    await User.deleteOne({ _id: duplicate._id })
    console.log('[verifyAndLinkJid] Duplicate row DELETED ✓')
  } else {
    console.log('[verifyAndLinkJid] No duplicate to merge (same phone — just JID linked).')
  }

  const final = await User.findOne({ phone }).lean()
  console.log('[verifyAndLinkJid] ── FINAL ROW ─────────────────')
  console.log('[verifyAndLinkJid] phone:', final?.phone, '| jid:', final?.jid)
  console.log('[verifyAndLinkJid] ─────────────────────────────────')
  return final
}

// ── Economy Inflation Tracking ────────────────────────────────────────────────
// Lightweight daily ledger stored in MongoDB.
// Tracks total coins generated (income) and removed (sinks) each calendar day.
// Staff can query this with the .ecostats command to detect inflation.

const econStatsSchema = new mongoose.Schema({
  date:      { type: String, unique: true },  // 'YYYY-MM-DD'
  generated: { type: Number, default: 0 },    // total coins injected today
  removed:   { type: Number, default: 0 },    // total coins removed today
}, { timestamps: false })
const EconStats = mongoose.model('EconStats', econStatsSchema)

function todayKey() {
  return new Date().toISOString().split('T')[0]
}

async function trackCurrencyGenerated(amount) {
  if (!amount || amount <= 0) return
  try {
    await EconStats.findOneAndUpdate(
      { date: todayKey() },
      { $inc: { generated: amount } },
      { upsert: true }
    )
  } catch {}
}

async function trackCurrencyRemoved(amount) {
  if (!amount || amount <= 0) return
  try {
    await EconStats.findOneAndUpdate(
      { date: todayKey() },
      { $inc: { removed: amount } },
      { upsert: true }
    )
  } catch {}
}

async function getEconStats(days = 7) {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - days)
  const dateStr = cutoff.toISOString().split('T')[0]
  return EconStats.find({ date: { $gte: dateStr } }).sort({ date: -1 }).lean()
}

async function getEconTotals() {
  const agg = await EconStats.aggregate([
    { $group: { _id: null, totalGenerated: { $sum: '$generated' }, totalRemoved: { $sum: '$removed' } } },
  ])
  return agg[0] || { totalGenerated: 0, totalRemoved: 0 }
}

// ── Gambling win-rate config (.setwin — owner only, commands/gamble.js) ────
async function getWinRate() {
  const doc = await GamblingConfig.findOneAndUpdate(
    { key: 'main' }, {}, { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean()
  return doc.win_rate
}

async function setWinRate(rate) {
  if (typeof rate !== 'number' || isNaN(rate) || rate < 0 || rate > 1) {
    throw new Error('win_rate must be a number between 0 and 1')
  }
  await GamblingConfig.findOneAndUpdate(
    { key: 'main' }, { win_rate: rate }, { upsert: true }
  )
  return rate
}

// ── Gambling stats (commands/gamble.js) ─────────────────────────────────────
const GAMBLE_HISTORY_CAP = 10

// Records one resolved bet: updates aggregate stats, biggest win/loss, and
// pushes an entry onto the capped history ring buffer. Does NOT touch wallet
// — callers apply the wallet change separately.
async function recordGamble(phone, { game, bet, win, payout, net }) {
  phone = cleanPhone(phone)
  const entry = { game, bet, win, net, at: new Date() }

  const update = {
    $inc: {
      gamble_played:  1,
      gamble_won:     win ? 1 : 0,
      gamble_lost:    win ? 0 : 1,
      gamble_wagered: bet,
      gamble_payout:  win ? payout : 0,
    },
    $push: {
      gamble_history: {
        $each: [entry],
        $position: 0,
        $slice: GAMBLE_HISTORY_CAP,
      },
    },
  }

  const user = await User.findOneAndUpdate({ phone }, update, { upsert: true, new: true }).lean()

  // Biggest win / loss are tracked separately since $max/$min against a
  // signed net needs a follow-up compare-and-set.
  if (win && net > (user.gamble_biggest_win || 0)) {
    await User.updateOne({ phone }, { $set: { gamble_biggest_win: net, gamble_biggest_win_game: game } })
  } else if (!win && Math.abs(net) > (user.gamble_biggest_loss || 0)) {
    await User.updateOne({ phone }, { $set: { gamble_biggest_loss: Math.abs(net) } })
  }

  return user
}

async function getGamblingStats(phone) {
  phone = cleanPhone(phone)
  const u = await User.findOne({ phone }).lean()
  if (!u) return null
  return {
    played:       u.gamble_played || 0,
    won:          u.gamble_won || 0,
    lost:         u.gamble_lost || 0,
    wagered:      u.gamble_wagered || 0,
    payout:       u.gamble_payout || 0,
    net:          (u.gamble_payout || 0) - (u.gamble_wagered || 0),
    biggestWin:   u.gamble_biggest_win || 0,
    biggestLoss:  u.gamble_biggest_loss || 0,
    history:      u.gamble_history || [],
  }
}

// Ranked by net gambling profit (payout - wagered), not total wealth.
async function getGamblingLeaderboard(limit = 10) {
  const users = await User.find({ gamble_played: { $gt: 0 } },
    'phone name gamble_wagered gamble_payout').lean()
  return users
    .map(u => ({ phone: u.phone, name: u.name, net: (u.gamble_payout || 0) - (u.gamble_wagered || 0) }))
    .sort((a, b) => b.net - a.net)
    .slice(0, limit)
}

async function getBiggestWins(limit = 10) {
  const users = await User.find({ gamble_biggest_win: { $gt: 0 } },
    'phone name gamble_biggest_win gamble_biggest_win_game').lean()
  return users
    .map(u => ({ phone: u.phone, name: u.name, amount: u.gamble_biggest_win, game: u.gamble_biggest_win_game }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit)
}

// ── Lottery (commands/gamble.js — .lottery) ─────────────────────────────────
// Single always-open pot. Entries accumulate until a draw is triggered
// (.gamble odds-gated staff command — not auto-scheduled yet).
async function getLotteryState() {
  return LotteryState.findOneAndUpdate(
    { key: 'main' }, {}, { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean()
}

async function buyLotteryEntries(phone, qty = 1) {
  phone = cleanPhone(phone)
  const state = await getLotteryState()
  const cost = state.entry_price * qty
  const existing = state.entries.find(e => e.phone === phone)
  if (existing) {
    await LotteryState.updateOne(
      { key: 'main', 'entries.phone': phone },
      { $inc: { 'entries.$.count': qty, jackpot: cost } }
    )
  } else {
    await LotteryState.updateOne(
      { key: 'main' },
      { $push: { entries: { phone, count: qty } }, $inc: { jackpot: cost } }
    )
  }
  return getLotteryState()
}

async function getUserLotteryEntries(phone) {
  phone = cleanPhone(phone)
  const state = await getLotteryState()
  return state.entries.find(e => e.phone === phone)?.count || 0
}

// Weighted random draw across all entries; awards the full jackpot to the
// winner's wallet and resets the pot. Intended to be triggered by a staff
// command or scheduled job — not wired to a cron here.
async function drawLottery() {
  const state = await getLotteryState()
  const pool = state.entries.flatMap(e => Array(e.count).fill(e.phone))
  if (pool.length === 0) return null

  const winnerPhone = pool[Math.floor(Math.random() * pool.length)]
  const payout = state.jackpot
  const winner = await User.findOneAndUpdate(
    { phone: winnerPhone },
    { $inc: { wallet: payout } },
    { new: true }
  ).lean()

  await LotteryState.updateOne(
    { key: 'main' },
    {
      $set: {
        jackpot: 0, entries: [],
        last_winner: winnerPhone,
        last_winner_name: winner?.name || winnerPhone,
        last_payout: payout,
        drawn_at: new Date(),
      },
    }
  )
  return { winnerPhone, winnerName: winner?.name || winnerPhone, payout }
}

// ── Bulk seed all cards from JSON files into MongoDB ──────────────────────────
// Usage: await db.seedAllCards(cardIndex, cardIndex2, cardIndexMazoku)
// cardIndex:    [{tier, title, url}]       — old shoob (numeric tier)
// cardIndex2:   [{name, tier, url, series}] — new shoob (numeric tier)
// cardIndexMazoku: [{id, name, tier, series, url}] — mazoku (C/R/SR/SSR/UR)
async function seedAllCards(cardIndex, cardIndex2, cardIndexMazoku) {
  const LOCAL_TO_LABEL = { '1':'T1','2':'T2','3':'T3','4':'T4','5':'T5','6':'T6','S':'TS','Z':'TZ' }
  const MAZOKU_PRICES  = { C:17500, R:27500, SR:37500, SSR:50000, UR:62500 }
  const TIER_PRICES_S  = { T1:17500, T2:27500, T3:37500, T4:50000, T5:62500, T6:72500, TS:90000, TZ:0 }

  const ops = []

  const pushOp = (imageUrl, name, tier, series, price) => {
    if (!imageUrl) return
    ops.push({
      updateOne: {
        filter: { image_url: imageUrl },
        update: {
          $setOnInsert: {
            name:        name || 'Unknown',
            tier:        tier || 'T1',
            series:      series || '',
            price:       price || 17500,
            image_url:   imageUrl,
            rarity:      RARITY_BY_TIER[tier] || 'Common',
            uploaded_by: 'system',
            external_id: imageUrl,
          },
        },
        upsert: true,
      },
    })
  }

  for (const c of (cardIndex || [])) {
    const tier = LOCAL_TO_LABEL[String(c.tier)] || String(c.tier)
    pushOp(c.url, c.title, tier, '', TIER_PRICES_S[tier] || 17500)
  }
  for (const c of (cardIndex2 || [])) {
    const tier = LOCAL_TO_LABEL[String(c.tier)] || String(c.tier)
    pushOp(c.url, c.name, tier, c.series || '', TIER_PRICES_S[tier] || 17500)
  }
  for (const c of (cardIndexMazoku || [])) {
    pushOp(c.url, c.name, c.tier, c.series || '', MAZOKU_PRICES[c.tier] || 17500)
  }

  if (!ops.length) return { inserted: 0, total: 0 }

  const BATCH = 1000
  let inserted = 0
  for (let i = 0; i < ops.length; i += BATCH) {
    const result = await Card.bulkWrite(ops.slice(i, i + BATCH), { ordered: false })
    inserted += result.upsertedCount || 0
    console.log(`[seedAllCards] batch ${Math.floor(i/BATCH)+1}/${Math.ceil(ops.length/BATCH)} — upserted so far: ${inserted}`)
  }

  const total = await Card.countDocuments()
  console.log(`[seedAllCards] DONE. new inserts: ${inserted}, total cards in DB: ${total}`)
  return { inserted, total }
}

async function getUserByJid(jid) {
  if (!jid) return null
  const cleanedJid = String(jid).includes('@') ? jid : `${jid}@s.whatsapp.net`
  try {
    return await User.findOne({ jid: cleanedJid }).lean()
  } catch {
    return null
  }
}

// ── Custom Frames (.upload frame / .frames / .setframe / .clearframes) ────

async function addFrame(name, image, mimeType, uploadedBy) {
  const clean = String(name).trim().toLowerCase()
  return Frame.findOneAndUpdate(
    { name: clean },
    { name: clean, image, mimeType, uploadedBy, createdAt: new Date() },
    { upsert: true, new: true }
  )
}

async function getFrames() {
  return Frame.find().sort({ createdAt: 1 }).lean()
}

async function getFrameByName(name) {
  return Frame.findOne({ name: String(name).trim().toLowerCase() }).lean()
}

async function clearFrames() {
  const res = await Frame.deleteMany({})
  await User.updateMany({}, { $set: { equipped_frame: null } })
  return res.deletedCount || 0
}

async function setEquippedFrame(phone, frameName) {
  return User.findOneAndUpdate({ phone }, { equipped_frame: frameName }, { new: true })
}

// Toggle the has_background flag on a custom frame (staff only).
async function setFrameBackground(name, hasBg) {
  return Frame.findOneAndUpdate(
    { name: String(name).trim().toLowerCase() },
    { has_background: !!hasBg },
    { new: true }
  )
}

// ── Paired Bots (.pair / .pfp / .img / .name) ──────────────────────────────

async function addPairedBot(phone, pairedBy) {
  return PairedBot.findOneAndUpdate(
    { phone },
    { $setOnInsert: { phone, pairedBy, name: 'Aqua', createdAt: new Date() } },
    { upsert: true, new: true }
  )
}

async function getPairedBots() {
  return PairedBot.find().lean()
}

async function getPairedBot(phone) {
  return PairedBot.findOne({ phone }).lean()
}

async function updatePairedBot(phone, updates) {
  return PairedBot.findOneAndUpdate({ phone }, updates, { new: true })
}

async function removePairedBot(phone) {
  return PairedBot.deleteOne({ phone })
}

// ── Manual account merge (staff-triggered, e.g. .merge / .merge all) ───────
// Same merge strategy as the .link flow's automatic duplicate-merge: take
// the higher stat from each account, migrate all phone-keyed collections,
// delete the duplicate row. Used when a duplicate was created by something
// OTHER than the .link flow (e.g. a @lid mention resolving to a phantom
// account before it had ever been mapped) — so it can't rely on the OTP
// step to trigger it.
async function mergeAccounts(masterPhone, duplicatePhone) {
  if (!masterPhone || !duplicatePhone || masterPhone === duplicatePhone) return null

  const [master, duplicate] = await Promise.all([
    User.findOne({ phone: masterPhone }).lean(),
    User.findOne({ phone: duplicatePhone }).lean(),
  ])
  if (!duplicate) return null

  // No master yet — just re-key the duplicate onto the canonical phone
  // instead of trying to "merge into" a record that doesn't exist.
  if (!master) {
    await User.updateOne({ phone: duplicatePhone }, { $set: { phone: masterPhone } })
    const [ucRes, upRes, invRes] = await Promise.all([
      UserCard.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
      UserPokemon.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
      Inventory.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
    ])
    return {
      merged: true, createdMaster: true,
      migrated: { cards: ucRes.modifiedCount, pokemon: upRes.modifiedCount, inventory: invRes.modifiedCount },
    }
  }

  const merge = {}
  if ((duplicate.xp || 0) > (master.xp || 0))                         merge.xp             = duplicate.xp
  if ((duplicate.level || 1) > (master.level || 1))                   merge.level          = duplicate.level
  if ((duplicate.wallet || 0) > (master.wallet || 0))                 merge.wallet         = duplicate.wallet
  if ((duplicate.bank || 0) > (master.bank || 0))                     merge.bank           = duplicate.bank
  if ((duplicate.gems || 0) > (master.gems || 0))                     merge.gems           = duplicate.gems
  if ((duplicate.streak || 0) > (master.streak || 0))                 merge.streak         = duplicate.streak
  if ((duplicate.pokemon_wins || 0) > (master.pokemon_wins || 0))     merge.pokemon_wins   = duplicate.pokemon_wins
  if ((duplicate.pokemon_losses || 0) > (master.pokemon_losses || 0)) merge.pokemon_losses = duplicate.pokemon_losses
  if (duplicate.name && duplicate.name !== duplicate.phone && (!master.name || master.name === master.phone)) {
    merge.name = duplicate.name
  }
  if (Object.keys(merge).length) await User.updateOne({ phone: masterPhone }, { $set: merge })

  const [ucRes, upRes, invRes] = await Promise.all([
    UserCard.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
    UserPokemon.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
    Inventory.updateMany({ phone: duplicatePhone }, { $set: { phone: masterPhone } }),
  ])
  await User.deleteOne({ _id: duplicate._id })

  return {
    merged: true,
    mergedFields: merge,
    migrated: { cards: ucRes.modifiedCount, pokemon: upRes.modifiedCount, inventory: invRes.modifiedCount },
  }
}

// ── Manual unlink (staff-triggered, e.g. .unlink) ───────────────────────────
// Clears the `jid` field off whichever User doc currently holds it. Used to
// free up the unique jid_1 index when a stale/duplicate row is blocking a
// fresh .link attempt (E11000 dup key on jid) — the row is left otherwise
// untouched, so the affected user can .reg + .link again afterward.
async function unlinkJid(target) {
  if (!target) return null
  const cleanedJid = String(target).includes('@') ? target : `${cleanPhone(target)}@s.whatsapp.net`

  const existing = await User.findOne({ jid: cleanedJid }).lean()
  if (!existing) return null

  await User.updateOne({ _id: existing._id }, { $unset: { jid: '' } })
  return { unlinked: true, phone: existing.phone, jid: cleanedJid }
}

// Batch lookup — used by .mergecheck all / .merge all to avoid one DB
// round-trip per participant across every group the bot is in.
async function getUsersByPhones(phones) {
  if (!phones || !phones.length) return []
  return User.find({ phone: { $in: phones } }).lean()
}

// ── Land functions ──────────────────────────────────────────────────────────
async function getOwnedLand(phone)      { return OwnedLand.find({ phone: cleanPhone(phone) }).lean() }
async function getOwnedLandById(id)     { return OwnedLand.findById(id).lean().catch(() => null) }
async function buyLand(phone, type, value) {
  const doc = await OwnedLand.create({ phone: cleanPhone(phone), type, value })
  return doc.toObject()
}
async function updateLand(id, updates)  { return OwnedLand.findByIdAndUpdate(id, updates, { new: true }).lean().catch(() => null) }
async function deleteLand(id)           { return OwnedLand.findByIdAndDelete(id).catch(() => null) }

// ── Property functions ──────────────────────────────────────────────────────
async function getOwnedProperties(phone)   { return OwnedProperty.find({ phone: cleanPhone(phone) }).lean() }
async function getOwnedPropertyById(id)    { return OwnedProperty.findById(id).lean().catch(() => null) }
async function buyProperty(phone, type, value) {
  const doc = await OwnedProperty.create({ phone: cleanPhone(phone), type, value })
  return doc.toObject()
}
async function updateProperty(id, updates) { return OwnedProperty.findByIdAndUpdate(id, updates, { new: true }).lean().catch(() => null) }
async function deleteProperty(id)          { return OwnedProperty.findByIdAndDelete(id).catch(() => null) }

// ── Market state functions (goods price drift) ───────────────────────────────
async function getMarketState() {
  let state = await MarketState.findOne({ singleton: 'main' }).lean()
  if (!state) {
    const doc = await MarketState.create({ singleton: 'main', prices: {}, updatedAt: new Date() })
    state = doc.toObject()
  }
  return state
}
async function setMarketPrices(prices) {
  return MarketState.findOneAndUpdate(
    { singleton: 'main' },
    { $set: { prices, updatedAt: new Date() } },
    { upsert: true, new: true }
  ).lean()
}

// ── Auction functions ───────────────────────────────────────────────────────
async function createAuction(sellerPhone, assetType, assetId, assetLabel, startingBid, durationMs) {
  const doc = await Auction.create({
    seller_phone: cleanPhone(sellerPhone),
    assetType, assetId, assetLabel,
    startingBid, currentBid: startingBid,
    endsAt: new Date(Date.now() + durationMs),
  })
  return doc.toObject()
}
async function getActiveAuctions() { return Auction.find({ active: true, endsAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean() }
async function getAuctionById(id)  { return Auction.findById(id).lean().catch(() => null) }
async function getUserAuctions(phone) { return Auction.find({ seller_phone: cleanPhone(phone) }).sort({ createdAt: -1 }).lean() }
async function placeBid(id, phone, amount) {
  const auction = await Auction.findById(id).catch(() => null)
  if (!auction || !auction.active || auction.endsAt < new Date()) return null
  if (amount <= auction.currentBid) return { tooLow: true, currentBid: auction.currentBid }
  auction.currentBid = amount
  auction.highestBidder = cleanPhone(phone)
  await auction.save()
  return auction.toObject()
}
async function closeAuction(id) { return Auction.findByIdAndUpdate(id, { active: false }, { new: true }).lean().catch(() => null) }
async function getExpiredActiveAuctions() { return Auction.find({ active: true, endsAt: { $lte: new Date() } }).lean() }

// ── Trade functions ─────────────────────────────────────────────────────────
async function getActiveTrade(phone) {
  phone = cleanPhone(phone)
  return TradeOffer.findOne({ status: 'pending', $or: [{ userA: phone }, { userB: phone }] }).lean()
}
async function createTradeOffer(userA, userB) {
  const doc = await TradeOffer.create({ userA: cleanPhone(userA), userB: cleanPhone(userB) })
  return doc.toObject()
}
async function getTradeById(id) { return TradeOffer.findById(id).catch(() => null) }
async function updateTradeItems(id, side, items) {
  const field = side === 'A' ? 'itemsA' : 'itemsB'
  return TradeOffer.findByIdAndUpdate(id, { [field]: items, confirmedA: false, confirmedB: false }, { new: true }).lean().catch(() => null)
}
async function setTradeConfirmed(id, side, value) {
  const field = side === 'A' ? 'confirmedA' : 'confirmedB'
  return TradeOffer.findByIdAndUpdate(id, { [field]: value }, { new: true }).lean().catch(() => null)
}
async function setTradeStatus(id, status) { return TradeOffer.findByIdAndUpdate(id, { status }, { new: true }).lean().catch(() => null) }

module.exports = {
  supabase,
  // Users
  getUser, createUser, getOrCreateUser, updateUser, getUserByJid,
  // Dual-account detection
  recordUserIp, findSharedIpUsers, logCardTransfer, getTransferPartners,
  // Groups
  getGroup, getOrCreateGroup, updateGroup,
  // Warnings
  addWarning, getWarnings, resetWarnings,
  // AFK
  setAFK, getAFK, removeAFK, incrementAFKMentions,
  // Messages
  logMessage, getMessageCount, getActiveUsers, getTopUser,
  // Cooldowns
  setCooldown, getCooldown,
  getDailyUsage, incrementDailyUsage, msUntilNextUtcMidnight,
  // Inventory
  getInventory, addItem, removeItem,
  // Quest system
  getQuestBag, addQuestItem, removeQuestItem, getQuestProgress, updateQuestProgress,
  // Leaderboard
  getLeaderboard, getUserRank, getRichList, getUserCount, getGroupCount,
  // Diagnostics
  dbPing, dbStatus,
  // Cards
  addCard, getCards, getCard, getUserCards, getUserCardCount,
  assignCard, addUserCard, deleteUserCardById, updateUserCardById, getCardOwners, getOrCreateShoobCard,
  getCardByExternalId, getOwnerCountsBatch,
  addMutedUser, removeMutedUser, isUserMuted, deleteAllUsers, deleteAllUserData, wipeEntireDatabase,
  // Card-spawn
  setGroupCardSpawn, tickCardSpawn,
  // AI persona
  getAiPersona, setAiPersonaName, addAiPersonaFact, removeAiPersonaFact, clearAiPersonaFacts,
  // Pokémon
  getUserPokemon, getUserPokemonStats, addPokemon, updatePokemon, deletePokemon, addFriendship, getPokemonOwnersBySpeciesId,
  // Games
  getGame, createGame, updateGame, endGame,
  // Summer
  getSummerTokens, setSummerTokens, getSummerLeaderboard,
  // Guilds
  getGuild, getGuildByName, getGuildByMember, getUserGuild,
  createGuild, joinGuild, leaveGuild, updateGuild, deleteGuild, disbandGuild, getAllGuilds, listGuilds,
  addGuildXp, xpNeededForGuildLevel, getGuildMembersList,
  // Guild Expeditions
  getGuildExpedition, startGuildExpedition, addExpeditionContribution, setExpeditionBoss, damageExpeditionBoss,
  // Blacklist
  getBlacklist, addBlacklist, removeBlacklist,
  // Staff
  getMods, getBannedUsers,
  // Disabled commands
  getDisabledCommands, disableCommand, enableCommand,
  // Suspensions
  getSuspension, addSuspension, removeSuspension, getSuspensions,
  // Loans
  getLoan, createLoan, repayLoan, deleteLoan, getLoanTierForLevel, LOAN_TIERS,
  // Per-group disabled commands
  getGroupDisabledCmds, setGroupDisabledCmds,
  // All staff
  getAllStaff,
  // WA ↔ Web linking
  requestWaLink, verifyAndLinkJid, mergeAccounts, getUsersByPhones, unlinkJid,
  // Card seeding
  seedAllCards,
  // Economy inflation tracking
  trackCurrencyGenerated, trackCurrencyRemoved, getEconStats, getEconTotals,
  // Gambling stats
  recordGamble, getGamblingStats, getGamblingLeaderboard, getBiggestWins,
  // Gambling win-rate config
  getWinRate, setWinRate,
  // Lottery
  getLotteryState, buyLotteryEntries, getUserLotteryEntries, drawLottery,
  // Mongoose instance
  mongoose,
  // Custom Frames
  addFrame, getFrames, getFrameByName, clearFrames, setEquippedFrame, setFrameBackground,
  // Paired Bots
  addPairedBot, getPairedBots, getPairedBot, updatePairedBot, removePairedBot,
  // Land
  getOwnedLand, getOwnedLandById, buyLand, updateLand, deleteLand,
  // Properties
  getOwnedProperties, getOwnedPropertyById, buyProperty, updateProperty, deleteProperty,
  // Market state (goods price drift)
  getMarketState, setMarketPrices,
  // Auctions
  createAuction, getActiveAuctions, getAuctionById, getUserAuctions, placeBid, closeAuction, getExpiredActiveAuctions,
  // Trades
  getActiveTrade, createTradeOffer, getTradeById, updateTradeItems, setTradeConfirmed, setTradeStatus,
}
