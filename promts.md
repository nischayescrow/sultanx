Redis flow changes:
in whole backend project for redis caching i have followed same flow for all module:
when we get data i store data in redis and on update or delete or any other parent dependency data changed then i delete the stale cahced data.

what if i change that flow, intad of deleting the data se set updated data in cache when data or parent dependency modified

Questions:
what is cons of current redis flow?
what benefits we got after change?
what is trade off here?
what game industry follow the redis caching method?

before going futher give me answer of above question then i will tell to you build plan.
if i want to implement this then give me plan to implement it on all module?

Right now we only work in user backend only no admin changes:
I have used the redis in almost all user backend modules here,
go thourgh all user backend module redis usage and flow and for each module suggest which redis caching method to use based on module usage and industry standard then we will make full plan, do not create plan just give me table for all module.

as per you suggestion for Strongest write-through candidates let start these module redis flow migration first.
game-setting
player-inventory
reward-progress
car-config
mission-progress
user (only canonical user keys, not every derived localized response)

-after redis flow change for these modules make sure to test all apis working as expected if any dependencies of this module must be considered
-make sure that no stale data goes to user

- after these measure api response what we have achieved after these change give in final summary.

Client - server data validation:
regarding the client server data validation, in current car game we are using the unity as game engine and photon fusion with shared mode. here there is not dedicated game user where we can simulate the game so simulation of game happend each player own device and photon just pass on that data to other player.

so player can manipulate the data from his device and send false score to backend currently in user backend has no validation for score except dto validation.

how we can build data validation at backend to detect user data munipulation here.

with this unity and backend stack how game industry handle this cheating by player?

if you want to know anything about backend you can scan my project if needed.

Solution:

1. For the actual score problem: with Fusion Shared Mode you cannot prevent cheating, because no authority exists that saw the truth. The industry answer is to change what the client is allowed to assert. Today the client sends conclusions (xp: 4200, coins: 900). It should send raw gameplay evidence (drift time, checkpoint splits, position) and the server should compute the rewards. That single change converts an unbounded exploit into a bounded one and gives you a cheat signal for free.

2. Photon Realtime WebHooks. Fusion runs on Realtime, so you can configure your Photon app to call your backend on room create/join/leave/close.

3. Cross-player consensus: Data validation by other with low/high confidence calulcation in data.

Actions needed in backend:

- remove all reset/seed apis
- game-data-trxn : remove apis and must be used internally, do not expose to client
- game-data-trxn : for each trxn add some sourceRef(matchId) to avoid duplicate trxn for same asset
- add throttler / rate limit

i want to present document to my seniors about this research of each photon fusion:

list network strategy with short description,

benefits

for which application or apps which approach is more suitable based on its featurea + cuurent industry usage

security of this approach

cost

after release maintainance or other things to consider after game release.

chanllenges

solution of above challenges and how we can make more secure that approach if we want to go ahead with that approach.

final recommendation for our AAA car drifting game with client at UNITY and backend in nestjs+mongoDB.
our all most user going to be mobile users.

at end make sure add that table summary so visually we can see all detail from table.

we have decide to go with Photon fusion shared mode
now list all challenges this approach has in one place

then give solution of all challenges in brief what change we have to implement in Unity side and backend side.

how we can minimize the cheating or hacking in this approach.

give me the final report to here in chat first.

Our game has stack as given below: multiplayer game in unity for android + ios
front-end: Unity + Photon fusion(shared topology) + RCC
back-end: nestjs + mongodb + redis

we want to go ahead with this stack,
do deep research on internet(no need ask permision to search) and find
what industry do with stack to make game enviroment more secure or
minimize the cheating or hacking of game.

also give me list of all games you can find which follow the these stack or similar stack and also any strategy they follow for security.

Issue we have:

- as per earlier your suggestions

1. Observer: this is just another witness which can not prevent or stop cheating, observer can give manupulated data to backend without any validation.

2. Photon Webhook: do this webhooks have any limitation?? do they miss to trigger some time? any latency? because we make match creating or join or leave event do on webhook and if photon give late or no response then we can not store whole data in backend.

3. Cross player consesus : here if cheater share the false data they just got from photon because photon just pass on same data to all player so this also can not help to cache or prevent cheating.

give me suggest amy other way we can valiate data end my client to backend or any other method industry follow for this tech stack.

---
