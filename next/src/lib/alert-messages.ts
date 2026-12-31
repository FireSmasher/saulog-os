// What the alerts say. Per kind: begging, then offended and funny, then short and dry.
// The place in a list is part of notification_events.template_id: only add at the end.
// Title up to 40 characters, body up to 110, no em dashes, nothing about bodies or looks.
import type { Mood } from './mood.ts'

export type Kind = 'meal' | 'gym' | 'last1' | 'last2' | 'nofood' | 'photo' | 'freeze' | 'big' | 'week' | 'giveup'
// The iPhone shows two lines and the app picture, nothing else, so one sign in front of the title
// is the whole design there. Other devices also show the face (a file in public/widget).
export const LOOK: Record<Kind, [sign: string, face: Mood]> = {
  meal: ['📸', 'wait'],
  gym: ['💪', 'annoyed'],
  last1: ['🔥', 'offended'],
  last2: ['🚨', 'furious'],
  nofood: ['🌙', 'offended'],
  photo: ['🍣', 'wait'],
  freeze: ['❄️', 'frozen'],
  big: ['🏆', 'proud'],
  week: ['🎞️', 'happy'],
  giveup: ['👋', 'sleepy'],
}
type Line = [title: string, body: string]

export const ALERTS: Record<Kind, Line[][]> = {
  meal: [
    [
      ['Please. One photo.', '{Meal} is close. I will sit here nicely and wait.'],
      ['I ironed my salmon for this', '{Meal} soon. Please show me your plate.'],
      ['Pretty please, {meal}?', 'One photo and I am quiet all day. Promise.'],
      ['I am begging with both rice hands', 'Show me {meal}. That is all I want in life.'],
      ['Do it for the little rice guy', '{Meal} is in half an hour. Take me with you.'],
      ['Knock knock. It is me.', 'Me who? Me, waiting for a photo of {meal}.'],
      ['I dreamed about your {meal}', 'Please make the dream come true. One photo.'],
      ['Can I come to {meal}?', 'I do not eat much. I only look. One photo, please.'],
      ['I counted to a thousand', 'Now I need something else to count. {Meal}, please.'],
      ['Please feed your app', 'It is small, it is sushi, and it wants to see {meal}.'],
      ['One tiny favour', 'Eat {meal}. Photo first. Then I leave you alone.'],
      ['I saved you a seat', 'Next to me. Bring {meal} and your camera.'],
      ['My rice is getting cold', 'Warm me up with a photo of {meal}. Please.'],
      ['Say cheese. Or rice.', '{Meal} is coming up. Please let me see it.'],
    ],
    [
      ['Oh, so we do not talk now', 'Fine. I will just stand here. In my fish.'],
      ['You looked at me and ate alone', 'I saw nothing. That is the problem. Photo of {meal}.'],
      ['I told the soy sauce about you', 'It is also disappointed. Show us {meal}.'],
      ['Even the wasabi is crying', 'And wasabi never cries. One photo of {meal}.'],
      ['I am raw fish and still less cold', 'Than you today. {Meal}. Photo. Now.'],
      ['I will remember this', 'I have no brain, only rice. But I will remember. {Meal}?'],
      ['Did the pizza tell you to ignore me?', 'It did, right? Show me {meal}.'],
    ],
    [
      ['{Meal}. Photo.', 'That is all.'],
      ['Still nothing.', 'Open. Snap. Done.'],
      ['Food?', 'Show it.'],
      ['One photo.', 'Ten seconds.'],
      ['Hm.', '{Meal}.'],
      ['Waiting.', 'You know for what.'],
      ['Plate.', 'Camera.'],
    ],
  ],
  gym: [
    [
      ['Please take me to the gym', 'I will carry the towel. Half an hour until your usual time.'],
      ['The weights asked about you', 'Please come. They are lonely and very heavy.'],
      ['Pack the bag, please', 'It is almost your gym time. I already have my headband on.'],
      ['Just one set. Please.', 'And then maybe one more. You know how it goes.'],
      ['Shoes on? For me?', 'Gym time is in half an hour. I believe in you.'],
      ['I want to see you win', 'Please go. I made a small flag out of nori.'],
      ['Your bench is free', 'I can feel it in my rice. Please go now.'],
    ],
    [
      ['The bar thinks you moved away', 'I had to lie for you. Go and lift it.'],
      ['I trained. I am a snack.', 'What is your excuse? Gym, half an hour.'],
      ['The treadmill laughed at you', 'I would not let that stand. Go.'],
      ['Your gym card feels used', 'Actually it does not. That is the problem.'],
      ['Leg day called. You hung up.', 'Rude. Call back in person.'],
    ],
    [
      ['Gym.', 'Half an hour.'],
      ['Bag. Shoes. Go.', 'See you after.'],
      ['Lift.', 'Then rest.'],
      ['It is time.', 'You know where.'],
      ['Weights.', 'They wait.'],
    ],
  ],
  last1: [
    [
      ['Please, not like this', '{streak} in a row and two hours left. One photo saves it.'],
      ['I am holding the flame', 'My hands are rice. Hurry. {streak} are at stake.'],
      ['Do not let {streak} go', 'Please. Two hours. Anything you ate today.'],
      ['I cannot sleep like this', 'Two hours left. One photo and we both sleep well.'],
      ['The flame is getting small', 'Please blow on it. One photo before midnight.'],
    ],
    [
      ['{streak}. Gone. Because of you.', 'Not yet, but I am practising my sad face. Two hours.'],
      ['I already wrote the goodbye card', 'It is mean. Stop me. Two hours left.'],
      ['So {streak} mean nothing to you', 'They mean a lot to a small sushi. Two hours.'],
      ['I am telling everyone', 'That you left me at {streak}. You have two hours.'],
      ['Tonight I sleep in the fridge', 'Unless you save our {streak}. Two hours.'],
    ],
    [
      ['Two hours.', '{streak}. Your call.'],
      ['22:00.', 'Nothing logged.'],
      ['{streak}.', 'Two hours to keep them.'],
      ['Clock.', 'Ticking.'],
      ['Log one thing.', 'Then sleep.'],
    ],
  ],
  last2: [
    [
      ['Minutes left.', '{streak}. One photo.'],
      ['Now or never.', 'One tap saves {streak}.'],
      ['Last call.', 'Then the flame goes out.'],
      ['Almost midnight.', '{streak} are waiting.'],
      ['Quick.', 'Anything you ate. Now.'],
    ],
  ],
  // 23:00, nothing eaten today that I know of, and no streak to lose tonight.
  nofood: [
    [
      ['No food at all today?', 'One hour left. Log one thing you ate, or show me a photo.'],
      ['I have an empty plate for today', 'It is almost midnight. Tell me one thing you ate.'],
      ['Before you sleep', 'I saw no food today. One photo or one line is enough.'],
      ['Did we skip eating today?', 'I hope not. Log it now, the day closes at midnight.'],
      ['My notebook is blank', 'An hour to go. What did you eat today?'],
    ],
  ],
  // 22:00, his photo is there but he has not opened the app since.
  photo: [
    [
      ['I have your photo', 'It is not in your day yet. Open me once and it counts.'],
      ['Your plate is still waiting', 'You sent a photo. Open the app and I write it down.'],
      ['One tap to finish today', 'Your photo is here. Open me and the day is safe.'],
    ],
  ],
  freeze: [
    [
      ['A freeze saved you yesterday', 'Your {streak} are safe. My feet are still cold.'],
      ['I froze for you', 'Yesterday was empty. Your {streak} live on. You owe me soup.'],
      ['Brrr. You are welcome.', 'One freeze is gone, your {streak} are still here.'],
    ],
  ],
  big: [
    [
      ['Tomorrow is day {big}', 'I am so excited my rice is falling off. Keep going.'],
      ['Big day tomorrow: {big}', 'I bought a tiny hat. Do not ruin this.'],
      ['One more sleep until {big}', 'There is a present. I am not allowed to say more.'],
    ],
  ],
  week: [
    [
      ['Your week is ready', 'Seven days of food. I watched all of it twice.'],
      ['Sunday show', 'Starring: everything you ate this week.'],
      ['I made you an album', 'Your week, in photos. Come and look.'],
      ['Look what we did', 'Your week in photos and three numbers.'],
    ],
  ],
  giveup: [
    [
      ['Okay. I give up.', 'I will be quiet now. You know where I live. Come back any time.'],
      ['This is my last message', 'I am going back into the fridge. The door is open.'],
      ['I get it. Goodbye.', 'No more alerts from me. One photo and I am back.'],
    ],
  ],
}
