/**
 * Every change that involves two people happens inside one of these scripts, so nobody can ever observe or cause a
 * half-finished match. Node proposes; Redis decides.
 */
export const scripts = {
  /** KEYS session active q:video q:voice q:text · ARGV sid mode prefs now */
  hjEnqueue: {
    numberOfKeys: 5,
    lua: `
local st = redis.call('HGET', KEYS[1], 'state')
if redis.call('EXISTS', KEYS[2]) == 1 or (st and st ~= 'IDLE' and st ~= 'QUEUED') then return 'IN_MATCH' end
if redis.call('EXISTS', KEYS[1]) == 0 then return 'NO_SESSION' end
local target = ({video=KEYS[3], voice=KEYS[4], text=KEYS[5]})[ARGV[2]]
for i = 3, 5 do if KEYS[i] ~= target then redis.call('ZREM', KEYS[i], ARGV[1]) end end
redis.call('ZADD', target, 'NX', ARGV[4], ARGV[1])
redis.call('HSET', KEYS[1], 'state', 'QUEUED', 'mode', ARGV[2], 'prefs', ARGV[3], 'joinedAt', redis.call('ZSCORE', target, ARGV[1]))
redis.call('HDEL', KEYS[1], 'notice')
redis.call('HINCRBY', KEYS[1], 'rev', 1)
return 'OK'`,
  },
  /** KEYS session q:video q:voice q:text · ARGV sid */
  hjDequeue: {
    numberOfKeys: 4,
    lua: `
for i = 2, 4 do redis.call('ZREM', KEYS[i], ARGV[1]) end
if redis.call('HGET', KEYS[1], 'state') == 'QUEUED' then redis.call('HSET', KEYS[1], 'state', 'IDLE') return 1 end
return 0`,
  },
  /**
   * KEYS sA sB activeA activeB blocksA blocksB presence match deadlines matches recentA recentB queue
   * ARGV a b matchId mode now deadline minAlive source revA revB roomCode icebreaker
   */
  hjReserve: {
    numberOfKeys: 13,
    lua: `
local a, b, mid, mode, now = ARGV[1], ARGV[2], ARGV[3], ARGV[4], ARGV[5]
if a == b then return 'SELF' end
local need = ARGV[8] == 'queue' and 'QUEUED' or 'IDLE'
if redis.call('HGET', KEYS[1], 'state') ~= need then return 'A_BUSY' end
if redis.call('HGET', KEYS[2], 'state') ~= need then return 'B_BUSY' end
if redis.call('EXISTS', KEYS[3]) == 1 then return 'A_BUSY' end
if redis.call('EXISTS', KEYS[4]) == 1 then return 'B_BUSY' end
if need == 'QUEUED' then
  if not redis.call('ZSCORE', KEYS[13], a) or redis.call('HGET', KEYS[1], 'rev') ~= ARGV[9] then return 'A_BUSY' end
  if not redis.call('ZSCORE', KEYS[13], b) or redis.call('HGET', KEYS[2], 'rev') ~= ARGV[10] then return 'B_BUSY' end
end
local pa, pb = redis.call('ZSCORE', KEYS[7], a), redis.call('ZSCORE', KEYS[7], b)
if not pa or tonumber(pa) < tonumber(ARGV[7]) then return 'A_OFFLINE' end
if not pb or tonumber(pb) < tonumber(ARGV[7]) then return 'B_OFFLINE' end
if redis.call('SISMEMBER', KEYS[5], b) == 1 or redis.call('SISMEMBER', KEYS[6], a) == 1 then return 'BLOCKED' end
redis.call('ZREM', KEYS[13], a, b)
redis.call('HSET', KEYS[1], 'state', 'RESERVED', 'matchId', mid, 'mode', mode)
redis.call('HSET', KEYS[2], 'state', 'RESERVED', 'matchId', mid, 'mode', mode)
redis.call('SET', KEYS[3], mid, 'EX', 10800)
redis.call('SET', KEYS[4], mid, 'EX', 10800)
redis.call('HSET', KEYS[8], 'a', a, 'b', b, 'mode', mode, 'state', 'RESERVED', 'epoch', 1, 'createdAt', now, 'room', ARGV[11], 'icebreaker', ARGV[12])
redis.call('EXPIRE', KEYS[8], 10800)
redis.call('ZADD', KEYS[9], ARGV[6], mid)
redis.call('ZADD', KEYS[10], now, mid)
redis.call('ZADD', KEYS[11], now, b)
redis.call('ZADD', KEYS[12], now, a)
redis.call('EXPIRE', KEYS[11], 3600)
redis.call('EXPIRE', KEYS[12], 3600)
return 'OK'`,
  },
  /** KEYS match deadlines sA sB · ARGV sid matchId connectDeadline now */
  hjAccept: {
    numberOfKeys: 4,
    lua: `
local m = redis.call('HMGET', KEYS[1], 'state', 'a', 'b', 'mode')
if m[1] ~= 'RESERVED' then return m[1] or 'GONE' end
if ARGV[1] ~= m[2] and ARGV[1] ~= m[3] then return 'FORBIDDEN' end
redis.call('HSET', KEYS[1], 'accept:' .. ARGV[1], 1)
if redis.call('HEXISTS', KEYS[1], 'accept:' .. m[2]) == 0 or redis.call('HEXISTS', KEYS[1], 'accept:' .. m[3]) == 0 then return 'WAIT' end
local nxt = 'CONNECTING'
if m[4] == 'text' then
  nxt = 'CONNECTED'
  redis.call('HSET', KEYS[1], 'connectedAt', ARGV[4])
  redis.call('ZREM', KEYS[2], ARGV[2])
else redis.call('ZADD', KEYS[2], ARGV[3], ARGV[2]) end
redis.call('HSET', KEYS[1], 'state', nxt)
redis.call('HSET', KEYS[3], 'state', nxt)
redis.call('HSET', KEYS[4], 'state', nxt)
return 'READY'`,
  },
  /** KEYS match deadlines sA sB · ARGV sid matchId now */
  hjConnected: {
    numberOfKeys: 4,
    lua: `
local m = redis.call('HMGET', KEYS[1], 'state', 'a', 'b')
if m[1] ~= 'CONNECTING' then return 'NOOP' end
if ARGV[1] ~= m[2] and ARGV[1] ~= m[3] then return 'NOOP' end
redis.call('HSET', KEYS[1], 'conn:' .. ARGV[1], 1)
if redis.call('HEXISTS', KEYS[1], 'conn:' .. m[2]) == 0 or redis.call('HEXISTS', KEYS[1], 'conn:' .. m[3]) == 0 then return 'WAIT' end
redis.call('HSET', KEYS[1], 'state', 'CONNECTED', 'connectedAt', ARGV[3])
redis.call('HSET', KEYS[3], 'state', 'CONNECTED')
redis.call('HSET', KEYS[4], 'state', 'CONNECTED')
redis.call('ZREM', KEYS[2], ARGV[2])
return 'CONNECTED'`,
  },
  /** KEYS match deadlines matches disconnects sA sB activeA activeB log · ARGV matchId reason. Only the first caller gets OK. */
  hjEnd: {
    numberOfKeys: 9,
    lua: `
local m = redis.call('HMGET', KEYS[1], 'state', 'a', 'b')
if not m[1] or m[1] == 'ENDED' then return 'NOOP' end
redis.call('HSET', KEYS[1], 'state', 'ENDED', 'endReason', ARGV[2])
redis.call('EXPIRE', KEYS[1], 600)
redis.call('EXPIRE', KEYS[9], 600)
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('ZREM', KEYS[3], ARGV[1])
redis.call('ZREM', KEYS[4], m[2], m[3])
for i = 0, 1 do
  if redis.call('GET', KEYS[7 + i]) == ARGV[1] then redis.call('DEL', KEYS[7 + i]) end
  if redis.call('HGET', KEYS[5 + i], 'matchId') == ARGV[1] then redis.call('HSET', KEYS[5 + i], 'state', 'IDLE') redis.call('HDEL', KEYS[5 + i], 'matchId') end
end
return 'OK'`,
  },
  /** KEYS match · returns the new epoch, or 0 if the match is over */
  hjBumpEpoch: {
    numberOfKeys: 1,
    lua: `
local st = redis.call('HGET', KEYS[1], 'state')
if not st or st == 'ENDED' then return 0 end
return redis.call('HINCRBY', KEYS[1], 'epoch', 1)`,
  },
  /** KEYS room · ARGV sid. Claims the single guest seat. */
  hjClaimSeat: {
    numberOfKeys: 1,
    lua: `
local g = redis.call('HGET', KEYS[1], 'guest')
if g and g ~= ARGV[1] then return 0 end
if not g then redis.call('HSET', KEYS[1], 'guest', ARGV[1]) redis.call('HDEL', KEYS[1], 'approved') end
return 1`,
  },
  /** KEYS counter · ARGV max windowMs · returns 0 if allowed, else ms to wait */
  hjRateLimit: {
    numberOfKeys: 1,
    lua: `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
if n > tonumber(ARGV[1]) then return math.max(1, redis.call('PTTL', KEYS[1])) end
return 0`,
  },
} as const;
