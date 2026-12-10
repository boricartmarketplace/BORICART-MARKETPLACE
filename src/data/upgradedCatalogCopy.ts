import { Product } from '../types';
import { auditProductSalesCopy } from '../utils/salesCopyAudit';

export type TailoredSalesCopyPatch = Pick<
  Product,
  | 'headline'
  | 'shortDescription'
  | 'description'
  | 'storyHeadline'
  | 'storyText'
  | 'problem'
  | 'solution'
  | 'benefits'
  | 'urgencyNotice'
  | 'timerHeadline'
  | 'timerHours'
  | 'guaranteeText'
  | 'specifications'
  | 'usageInstructions'
  | 'reviewsList'
  | 'faqsList'
>;

export const PRE_WRITTEN_PRODUCT_COPY_BY_ID: Record<string, TailoredSalesCopyPatch> = {
  'bori-mold-remover-gel': {
    headline: 'Clear Black Mold From Your Bathroom Tiles & Sink Without Hard Scrubbing',
    shortDescription:
      'Thick cleaning gel that sticks to black mold on bathroom tiles, kitchen sinks, and washing machine rubber, clearing the dark stains without heavy scrubbing.',
    description:
      'Boricart Mold Remover Gel is made to clear stubborn black mold and dark stains that regular soap and water cannot remove. Because it is a thick gel, it stays right on wall tiles, shower corners, kitchen sink edges, and washing machine rubber rings without dripping off.\n\nJust squeeze the gel directly onto the dark spots, leave it for a few hours or overnight, and wipe or rinse clean. There is no harsh choking smell and no need to spoil your hands with wire sponge.',
    storyHeadline: 'How Mrs. Funke Cleared Years of Black Mold in Her Bathroom Overnight',
    storyText:
      'For months, Mrs. Funke in Ikeja hated stepping into her bathroom. Thick black mold kept growing along her shower wall tiles and kitchen sink edges. No matter how much bleach and iron sponge she used, her hands would hurt, the bathroom would smell choking, and the dark dirt still came back two weeks later.\n\nA neighbour told her to try Boricart Mold Remover Gel. "I squeezed the gel along the black lines before sleeping and left it," she said. "When I woke up the next morning and poured water, every single black mark washed off clean! My bathroom tiles looked white and fresh again."\n\nNo hard scrubbing, no coughing from harsh bleach, and no damaged hands. Over 1,400 Nigerian homes now keep a tube of this gel under their sink.',
    problem:
      'Black mold around shower tiles, sink edges, and washing machine rubber looks dirty, smells damp, and refuses to leave even after tiring scrubbing.',
    solution:
      'Boricart Mold Remover Gel clings directly onto the black spots and breaks the mold down from the root so you simply wipe or rinse it off clean.',
    benefits: [
      'Zero Hard Scrubbing: Apply the gel, wait a few hours, and rinse off clean.',
      'Thick No-Drip Gel: Stays firmly on upright wall tiles, corners, and sink edges.',
      'Gentle Mild Scent: Works cleanly without choking chemical fumes in closed bathrooms.',
      'Safe on Washing Machine Rubber: Clears black dirt inside front-loader machine seals safely.',
      'Fresh Clean Finish: Stops dark spots from coming back quickly after cleaning.',
    ],
    urgencyNotice:
      '⚡ FLASH DEAL: Get 20% OFF Today + Inspect Before Paying! Free nationwide delivery above ₦15,000.',
    timerHeadline: '🔥 SPECIAL DISCOUNT ENDS IN:',
    timerHours: 18,
    guaranteeText:
      'Pay only when our rider brings your Mold Remover Gel and you check it with your own eyes. Includes our 7-day free swap guarantee if the tube arrives damaged.',
    specifications:
      'Net Weight: 120g | Form: Thick Cling Gel | Smell: Mild Fresh Scent | Works On: Bathroom tile lines, sink edges, fridge rubber, shower glass, washing machine seals | Box Includes: 120g Tube + Pointed Nozzle',
    usageInstructions:
      '1. Wipe the moldy spot dry with a clean rag first.\n2. Squeeze the gel neatly along the black mold lines.\n3. Leave it for 4 to 8 hours (or overnight for very old black stains).\n4. Wipe clean with a wet cloth or pour water to rinse.',
    reviewsList: [
      {
        id: 'rev-mold-ng-1',
        author: 'Mrs. Funke Akindele',
        location: 'Ikeja, Lagos',
        rating: 5,
        comment:
          'I put this on my washing machine rubber seal before bed, and by morning all the black dirt wiped right off! Delivery reached me in less than 24 hours.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mold-ng-2',
        author: 'Dr. Chinedu Okafor',
        location: 'Wuse 2, Abuja',
        rating: 5,
        comment:
          'Used it on my guest bathroom wall tiles where mold had stayed for over a year. Zero choking smell and I paid cash after checking it at my gate.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mold-ng-3',
        author: 'Blessing Adeleke',
        location: 'Bodija, Ibadan',
        rating: 5,
        comment:
          'Saved me money from calling a tiler to re-cement my kitchen sink edges. The pointed mouth makes it very neat to squeeze.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mold-ng-4',
        author: 'Tega Efe',
        location: 'GRA Phase 2, Port Harcourt',
        rating: 5,
        comment:
          'Port Harcourt damp weather brings mold fast, so I bought the 2-pack. Clears bathroom corners cleanly without ruining my nails.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-mold-ng-1',
        question: 'Do I have to scrub with iron sponge after putting the gel?',
        answer:
          'No! Just dry the surface first, squeeze the gel on the black mold, leave it for 4 to 8 hours, and rinse or wipe gently with a damp cloth.',
      },
      {
        id: 'faq-mold-ng-2',
        question: 'Is it safe for front-loader washing machine rubber and fridge seals?',
        answer:
          'Yes. It cleans out the black stains inside rubber seals cleanly without cutting or spoiling the rubber.',
      },
      {
        id: 'faq-mold-ng-3',
        question: 'Can I check the product when the rider arrives before paying?',
        answer:
          'Yes! You pay ₦0 upfront. Inspect your parcel when our rider reaches your doorstep anywhere in Nigeria, then pay by cash or transfer.',
      },
      {
        id: 'faq-mold-ng-4',
        question: 'How fast is delivery across Nigeria?',
        answer:
          'We deliver to doorsteps across all 36 states and FCT Abuja within 1 to 4 business days. Orders above ₦15,000 get free delivery.',
      },
    ],
  },

  'bori-drain-blockage-remover': {
    headline: 'Open Blocked Kitchen Sinks & Bathroom Drains Fast Without Calling a Plumber',
    shortDescription:
      'Strong foaming drain powder that melts away cooking oil, hair tangles, soap dirt, and leftover food blocking your kitchen sink or bathroom floor drain.',
    description:
      'Stop letting dirty standing water sit in your kitchen sink or bathroom floor. Boricart Drain Blockage Remover goes down into your pipe and creates an active foaming wash that melts hair, palm oil, cooking fat, and thick soap dirt in 15 to 30 minutes.\n\nIt clears both the blockage and the bad toilet/sink smell without damaging normal PVC house pipes. Keep a bottle at home so you never pay ₦15,000+ for an emergency plumber again.',
    storyHeadline: 'How Tunde Cleared His Blocked Kitchen Sink in 20 Minutes Without a Plumber',
    storyText:
      'Every Sunday evening in Surulere, Tunde’s kitchen sink refused to go down. Palm oil, rice grains, and soap had blocked the pipe underneath, and dirty smelly water would fill the basin whenever anyone washed plates. The last plumber he called charged ₦18,000 just to open the pipe and still messed up his kitchen floor.\n\nWhen his wife bought Boricart Drain Blockage Remover, he poured two caps inside the sink and added a cup of warm water. Twenty minutes later, they heard the water rush straight down with zero blockage!\n\n"The bad smell vanished immediately and the sink drains like a brand-new house," Tunde shared. "Now I keep one extra bottle in my store so we never get stuck again."',
    problem:
      'Hair, cooking oil, and food waste slowly block sink and bathroom pipes, leaving smelly standing water and forcing you to pay expensive plumbers.',
    solution:
      'Boricart Drain Blockage Remover foams deep inside the pipe to dissolve trapped grease, hair, and soap buildup in under 30 minutes without melting PVC pipes.',
    benefits: [
      'Opens Pipes in 15–30 Minutes: Melts cooking fat, hair, and food bits quickly.',
      'Kills Bad Sink & Bathroom Smells: Flushes away rotting dirt hiding inside pipes.',
      'Safe for House Pipes: Works cleanly in PVC, plastic, and metal pipes without cracking them.',
      'Saves Plumber Money: Handles tough household blockages yourself for a fraction of plumber fees.',
      'Easy Measure Cap: Simply pour, add warm water, wait, and flush with water.',
    ],
    urgencyNotice:
      '⚡ SAVE TODAY: Clear Any Blocked Sink in Minutes • Nationwide Pay on Delivery! Free delivery above ₦15,000.',
    timerHeadline: '🔥 TODAY’S SPECIAL PROMO ENDS IN:',
    timerHours: 20,
    guaranteeText:
      'Inspect the sealed bottle at your doorstep anywhere in Nigeria before paying. Backed by our 7-day free swap guarantee if there is any pack fault.',
    specifications:
      'Net Weight: 260g | Type: Fast-Foaming Granule Powder | Works In: Kitchen sinks, bathroom floor drains, washbasins, toilet pipes | Safe On: PVC, plastic, iron & copper pipes | Action Time: 15–30 minutes',
    usageInstructions:
      '1. Scoop away any standing water above the drain hole if possible.\n2. Pour 1 to 2 capfuls of the powder into the drain pipe.\n3. Slowly pour about 1 cup of warm (not boiling) water to start the foaming action.\n4. Wait 15 to 30 minutes, then flush with plenty of clean water.',
    reviewsList: [
      {
        id: 'rev-drain-ng-1',
        author: 'Tunde Balogun',
        location: 'Surulere, Lagos',
        rating: 5,
        comment:
          'My kitchen sink was blocked for 3 days from cooking oil. Two caps of this powder and warm water cleared everything cleanly in 25 minutes!',
        date: '2 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-drain-ng-2',
        author: 'Hauwa Musa',
        location: 'Garki, Abuja',
        rating: 5,
        comment:
          'Hair had blocked our family bathroom floor drain. This melted everything and removed that sour pipe smell completely.',
        date: '4 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-drain-ng-3',
        author: 'Chukwuemeka Nwosu',
        location: 'New Haven, Enugu',
        rating: 5,
        comment:
          'Used it in my barbing salon washbasins where hair always clogs the pipe. Works like magic and didn’t spoil our PVC pipes.',
        date: '6 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-drain-ng-4',
        author: 'Bukola Adeyemi',
        location: 'Ring Road, Ibadan',
        rating: 5,
        comment:
          'Delivered straight to my shop in Ibadan. Paid on delivery after checking it. Every kitchen needs a bottle of this.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-drain-ng-1',
        question: 'Will it melt or spoil my plastic PVC pipes?',
        answer:
          'No! Use warm (not boiling) water as written on the label. It is safe for PVC, plastic, and metal home pipes.',
      },
      {
        id: 'faq-drain-ng-2',
        question: 'Does it work on both hair clogs and kitchen cooking oil?',
        answer:
          'Yes! It breaks down cooking fat, palm oil buildup, soap dirt, food crumbs, and tangled hair inside sinks and bathroom drains.',
      },
      {
        id: 'faq-drain-ng-3',
        question: 'How much do I use for one blocked sink?',
        answer:
          'Usually 1 to 2 bottle caps with warm water is enough. For very stubborn old blockages, repeat once more.',
      },
      {
        id: 'faq-drain-ng-4',
        question: 'Can I pay when it reaches my house?',
        answer:
          'Yes! Nationwide Cash or Transfer on Delivery across all 36 states and FCT Abuja. Check it first before paying.',
      },
    ],
  },

  'bori-nail-free-glue': {
    headline: 'Hang Heavy Shelves, Mirrors & Racks Without Drilling Holes or Spoiling Tiles',
    shortDescription:
      'Super-strong waterproof wall glue that holds shelves, mirrors, spice racks, and towel bars tightly on tiles, glass, wood, and painted walls with zero nails.',
    description:
      'Stop cracking expensive bathroom tiles or upsetting your landlord with hammer and nails. Boricart Nail-Free Glue bonds bathroom caddies, kitchen spice racks, heavy mirrors, curtain rods, and hooks firmly onto smooth walls—holding up to 60kg once dry.\n\nIt is 100% waterproof, so steam from hot showers or water splashes in the kitchen will never make your shelves drop.',
    storyHeadline: 'How Chinedu Set Up His Whole Rented Apartment Without Putting One Nail in the Wall',
    storyText:
      'When Chinedu moved into his new apartment in Port Harcourt, his landlord warned him strictly: "Do not drill my bathroom tiles or hammer nails into my walls, or you will pay for full wall repairs!" He wondered how he would hang his bathroom soap rack, mirror, and kitchen spoon hanger.\n\nA friend sent him Boricart Nail-Free Glue. He wiped his bathroom wall dry, applied strips of the glue behind his metal shower rack, pressed it for 30 seconds, and left it taped until the next day.\n\n"That heavy steel rack has held 5 big bottles of shampoo and soap for 8 months now without shaking once," Chinedu laughed. "Zero noise, zero cracked tiles, and my landlord is happy!"',
    problem:
      'Hammering nails or drilling electric holes cracks wall tiles, makes dirty dust, needs expensive drill tools, and gets tenants in trouble with landlords.',
    solution:
      'Boricart Nail-Free Glue grips tiles, marble, glass, and metal strongly—holding up to 60kg safely with no nails, no drilling, and zero water damage.',
    benefits: [
      'No Drilling or Nails Needed: Hang things cleanly without cracking tiles or upsetting landlords.',
      'Holds Up to 60kg Weight: Strong enough for metal spice racks, mirrors, and heavy hooks.',
      '100% Waterproof Grip: Never loosens inside steamy bathrooms or wet kitchen sinks.',
      'Sticks on Almost Any Surface: Works on ceramic tiles, marble, glass, metal, and smooth wood.',
      'Clean Removal When Moving: Can be softened with gentle heat and scraped off if you relocate.',
    ],
    urgencyNotice:
      '⚡ SMART HOME DEAL: Mount Anything Without Nails • Order Above ₦15,000 for FREE Nationwide Delivery!',
    timerHeadline: '🔥 LIMITED OFFER ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Open and inspect your Nail-Free Glue tubes at your doorstep before paying. Includes our 7-day free swap guarantee for any pack defect.',
    specifications:
      'Tube Weight: 60g | Max Hold Weight: Up to 60kg (once fully set) | Waterproof: Yes (100% Shower & Kitchen Safe) | Works On: Ceramic tile, marble, glass, aluminium, stainless steel, smooth wood | Drying Time: 48 hours full strength',
    usageInstructions:
      '1. Clean off dust, oil, and water from both the wall and the back of the item.\n2. Squeeze the glue in straight vertical lines (leave little gaps for air).\n3. Press firmly onto the wall for 30 to 60 seconds.\n4. Hold heavy items in place with masking/cellotape for 48 hours before putting weight on them.',
    reviewsList: [
      {
        id: 'rev-glue-ng-1',
        author: 'Chinedu Eze',
        location: 'Rumuola, Port Harcourt',
        rating: 5,
        comment:
          'Mounted two heavy bathroom racks and my shaving mirror on ceramic tiles without calling anyone with a drilling machine. Still rock solid!',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-glue-ng-2',
        author: 'Sadiq Abdullahi',
        location: 'Kano Municipal, Kano',
        rating: 5,
        comment:
          'Used it in our kitchen to fix the heavy pot-lid hanger on wall tiles. Just give it 48 hours with support tape and it holds like concrete.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-glue-ng-3',
        author: 'Kemi Ogunleye',
        location: 'Lekki Phase 1, Lagos',
        rating: 5,
        comment:
          'My landlord is strict about tiles so this saved me! Fixed all my bathroom organizers neatly in 10 minutes.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-glue-ng-4',
        author: 'Adaobi Umeh',
        location: 'Awka, Anambra',
        rating: 5,
        comment:
          'Very strong glue! I checked the seal when the dispatch rider brought it before paying. Buying 3 more tubes for our office.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-glue-ng-1',
        question: 'Can I put heavy bottles on my rack right after sticking it?',
        answer:
          'Wait 48 hours (2 days) using temporary support tape so the glue dries completely inside. After that, it can hold up to 60kg firmly.',
      },
      {
        id: 'faq-glue-ng-2',
        question: 'Will hot bathroom water or steam make it fall off?',
        answer:
          'No! Once fully dried, the glue is 100% waterproof and handles bathroom steam and kitchen splashes easily.',
      },
      {
        id: 'faq-glue-ng-3',
        question: 'Which walls does it work best on?',
        answer:
          'It works best on ceramic tiles, marble, glass, metal, and smooth wood. Avoid loose peeling paint or dusty wallpaper.',
      },
      {
        id: 'faq-glue-ng-4',
        question: 'How do I get free delivery?',
        answer:
          'Any order above ₦15,000 gets 100% FREE nationwide doorstep delivery. You can buy multiple tubes or combine items to pass ₦15,000!',
      },
    ],
  },

  'bori-motion-sensor-light': {
    headline: 'Light That Turns On Automatically When You Walk Past in the Dark',
    shortDescription:
      'Cordless magnetic rechargeable LED light that automatically lights up wardrobes, stairs, hallways, and kitchens whenever you step near at night.',
    description:
      'No more stumbling in dark corridors during NEPA blackouts or waking your partner up with bright ceiling bulbs. This wireless Motion Sensor Light switches on the moment you walk within 3 to 5 meters in the dark, and turns itself off 20 seconds after you leave.\n\nIt attaches anywhere in 5 seconds using the peel-and-stick magnetic pad—zero electrician, zero wiring—and one USB charge lasts up to 90 days.',
    storyHeadline: 'How Mama Chisom Stopped Worrying About Dark Stairs During Midnight Blackouts',
    storyText:
      'Every time power went off at night in Enugu, Mama Chisom worried about her elderly mother walking down the hallway to use the bathroom or looking for her glasses inside the dark wardrobe. Keeping the inverter bulb on all night drained the battery fast.\n\nShe fixed three Boricart Motion Sensor Lights along the corridor wall, inside the wardrobe, and near the kitchen stairs—no wires, just peel and stick. Now, the moment anyone steps into the passage, the soft warm light comes on by itself!\n\n"My mum feels so safe walking at night now, and we only charge the lights once every two months with a normal USB phone charger," Mama Chisom said.',
    problem:
      'Walking around dark rooms, staircases, and wardrobes during power cuts is risky, and leaving bright house bulbs on all night wastes inverter and prepaid meter units.',
    solution:
      'This wireless magnetic Motion Sensor Light shines soft, clear light the second it senses movement in the dark and switches off automatically when you walk away.',
    benefits: [
      'Turns On By Itself: Detects movement from 3 to 5 meters away in dark rooms.',
      'Saves Battery & Prepaid Light: Switches off by itself 20 seconds after you leave.',
      'Zero Electrician Needed: Stick the magnet plate on any wall, wardrobe, or cupboard in 5 seconds.',
      'Long USB Charge: One charge lasts up to 90 days of normal night movement.',
      'Gentle on the Eyes: Bright enough to see clearly without blinding sleepy eyes.',
    ],
    urgencyNotice:
      '⚡ BLACKOUT SAVER DEAL: Peel, Stick & Light Up Any Dark Corner • Free Nationwide Delivery Above ₦15,000!',
    timerHeadline: '🔥 SPECIAL OFFER ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Test the motion sensor light when the rider reaches your doorstep before paying! Protected by our 7-day free factory swap guarantee.',
    specifications:
      'Battery: 600mAh Built-in Rechargeable | Charging: USB Cable Included | Sensor Reach: 3–5 meters (120° wide angle) | Auto-Off: 20 seconds after no movement | Mounting: Magnetic 3M Sticky Pad (Included) | Light Color: Soft Warm / Cool Glow',
    usageInstructions:
      '1. Charge the light for 2 hours with the included USB cable.\n2. Peel the 3M sticky magnet pad and stick it cleanly inside your wardrobe, hallway, or stair wall.\n3. Switch the light to AUTO mode and snap it onto the magnet—it lights up automatically whenever you pass in the dark.',
    reviewsList: [
      {
        id: 'rev-light-ng-1',
        author: 'Chisom Nwachukwu',
        location: 'Independence Layout, Enugu',
        rating: 5,
        comment:
          'Put one inside my dark wardrobe and two on the staircase. Now I don’t even touch phone torch when dressing up early morning!',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-light-ng-2',
        author: 'Femi Adeyinka',
        location: 'Bodija, Ibadan',
        rating: 5,
        comment:
          'Very smart for Nigerian nights. Battery lasts very long and the magnet makes it easy to pull off and charge.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-light-ng-3',
        author: 'Zainab Bello',
        location: 'Maitama, Abuja',
        rating: 5,
        comment:
          'Tested it right in front of the dispatch rider in Abuja before paying. Clean bright glow that does not hurt the eyes.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-light-ng-4',
        author: 'Uchechukwu Obi',
        location: 'Festac Town, Lagos',
        rating: 5,
        comment:
          'Bought 3 pieces for kitchen cabinets and corridor. Saves my prepaid meter and keeps my kids from tripping on stairs at night.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-light-ng-1',
        question: 'Does it stay on during the daytime?',
        answer:
          'No! In AUTO mode it saves battery by staying off in bright rooms and only turns on when it detects movement in the dark.',
      },
      {
        id: 'faq-light-ng-2',
        question: 'Do I need to buy dry-cell batteries?',
        answer:
          'Never! It has a built-in rechargeable battery. Just pull it off the magnet and recharge with the USB cable included in the pack.',
      },
      {
        id: 'faq-light-ng-3',
        question: 'Can it fall off the wall easily?',
        answer:
          'Not if stuck on a clean dry surface like wood wardrobe, tile, glass, or smooth painted wall. The magnet holds the light tightly.',
      },
      {
        id: 'faq-light-ng-4',
        question: 'Can I pay cash when delivered to my state?',
        answer:
          'Yes! We deliver across all 36 states + FCT Abuja with Pay on Delivery—and orders above ₦15,000 enjoy free delivery.',
      },
    ],
  },

  'bori-spin-scrubber': {
    headline: 'Wash Bathroom Tiles, Bathtubs & Kitchen Floors Without Bending or Back Pain',
    shortDescription:
      'Strong cordless spinning brush with 4 brush heads and a long extendable handle that scrubs bathroom tiles, shower corners, and kitchen grease fast.',
    description:
      'Stop kneeling on hard wet bathroom floors until your waist and knees hurt. The Boricart Cordless Electric Spin Scrubber does all the hard circular scrubbing for you with a powerful spinning motor and a handle that stretches up to 120cm.\n\nIt comes with 4 different brush heads—flat brush for floors, dome brush for bathtubs and sinks, pointed corner brush for wall grout, and soft sponge head for glass and stoves. Just guide it lightly and watch soap scum and grease disappear.',
    storyHeadline: 'How Aunty Shade Finished Weekly Bathroom Cleaning in 10 Minutes Without Waist Pain',
    storyText:
      'Every Saturday morning in Ibadan, Aunty Shade dreaded washing her three bathrooms. Bending down with a hand brush to scrub floor tiles and wall corners left her with serious lower-back pain for the rest of the weekend.\n\nWhen her daughter ordered the Boricart Electric Spin Scrubber for her, Saturday cleaning changed forever. She clicked on the corner brush, stretched the handle, and stood straight up while the spinning head scrubbed the tiles and bathtub sparkling clean.\n\n"I did not kneel once and my waist did not pain me at all!" Aunty Shade beamed. "Even my high bathroom wall tiles that I couldn’t reach before are shining now."',
    problem:
      'Scrubbing bathroom tiles, tubs, and greasy kitchen walls on your knees with small hand brushes wastes hours and causes painful back and knee aches.',
    solution:
      'The cordless spinning motor and long extendable handle scrub off soap scum, bathroom dirt, and kitchen grease in seconds while you stand comfortably upright.',
    benefits: [
      'No Bending or Kneeling: Long handle stretches from 60cm to 120cm so you stand comfortably.',
      'Fast Spinning Power: Strong 300+ RPM motor scrubs tough dirt way faster than hand brushing.',
      '4 Brush Heads Included: Handles floors, tubs, tight wall corners, and glass/stoves.',
      'Waterproof Head: Safe to use directly inside wet showers and soapy bathtubs.',
      'Free Nationwide Delivery Included: Above ₦15,000, so doorstep delivery across Nigeria is ₦0!',
    ],
    urgencyNotice:
      '⚡ BEST SELLER DEAL: Includes 4 Brush Heads + FREE Nationwide Doorstep Delivery Across Nigeria!',
    timerHeadline: '🔥 FLASH SALE ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Power it on and test the spinning heads when the rider reaches your house before paying! Includes a 7-day free swap guarantee for any factory fault.',
    specifications:
      'Motor Power: High-Torque 300–380 RPM | Battery: 2500mAh Rechargeable (Up to 90 mins work per charge) | Charging: USB-C Cable Included | Handle Length: 60cm to 120cm Extendable | Waterproof Level: IPX7 Head | Included Heads: Flat, Dome, Corner, Sponge',
    usageInstructions:
      '1. Charge the scrubber with the included USB-C cable before first use.\n2. Snap on the brush head you need and adjust the handle length.\n3. Pour your normal soap or bathroom cleaner onto the tiles.\n4. Switch on and guide the spinning head gently over the dirt—no hard pressing needed—then rinse clean.',
    reviewsList: [
      {
        id: 'rev-scrub-ng-1',
        author: 'Mrs. Shade Oguntimehin',
        location: 'Akobo, Ibadan',
        rating: 5,
        comment:
          'Bought this because of my waist pain and honestly it is worth every Naira. Washed two bathrooms standing straight up in 15 minutes!',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-scrub-ng-2',
        author: 'Oluwaseun Martins',
        location: 'Yaba, Lagos',
        rating: 5,
        comment:
          'The corner brush cleared dirt between my shower wall tiles that normal hand sponge never touched. Delivery to Lagos was free and fast.',
        date: '2 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-scrub-ng-3',
        author: 'Ngozi Ike',
        location: 'Asokoro, Abuja',
        rating: 5,
        comment:
          'Very strong motor, does not stop spinning when pressed against the bathtub. Battery lasted all my 4 bathrooms on one charge.',
        date: '4 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-scrub-ng-4',
        author: 'Bassey Ekpo',
        location: 'Ewet Housing, Uyo',
        rating: 5,
        comment:
          'Got my package in Uyo within 3 days with zero delivery fee. Checked all 4 brush heads with the rider before transferring.',
        date: '6 days ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-scrub-ng-1',
        question: 'Is it strong enough to clean stubborn bathroom dirt without stopping?',
        answer:
          'Yes! The motor runs at 300–380 RPM so it stays strong on tiles, tubs, and kitchen floors. You only need light pressure and your normal soap.',
      },
      {
        id: 'faq-scrub-ng-2',
        question: 'How long does the battery last per charge?',
        answer:
          'One full charge gives up to 90 minutes of continuous cleaning—more than enough to wash multiple bathrooms and your kitchen floor.',
      },
      {
        id: 'faq-scrub-ng-3',
        question: 'Does it include extra brush heads in the box?',
        answer:
          'Yes! All 4 interchangeable heads (Flat tile brush, Dome tub brush, Pointed corner brush, and Soft sponge pad) plus the extension rod come inside the box.',
      },
      {
        id: 'faq-scrub-ng-4',
        question: 'Is delivery really free to my state?',
        answer:
          'Yes! Because this scrubber is above ₦15,000, Boricart covers 100% of your doorstep delivery fee to all 36 states and FCT Abuja.',
      },
    ],
  },

  'bori-spray-mop': {
    headline: 'Mop Your Entire House Fast Without Carrying Heavy Water Buckets',
    shortDescription:
      'Lightweight 360-degree rotating spray mop with an attached 450ml water tank and washable thick microfiber pad that cleans and dries tiles in seconds.',
    description:
      'Forget dragging heavy buckets of dirty mop water from room to room and waiting 30 minutes for slippery tiles to dry. The Boricart 3-in-1 Spray Mop holds water and your floor disinfectant inside its built-in 450ml bottle. Just squeeze the handle trigger to mist the floor lightly and wipe clean in one smooth pass.\n\nThe thick microfiber pad traps dust, hair, and kitchen oil spills cleanly and dries fast so kids and elders do not slip on wet tiles.',
    storyHeadline: 'How Ngozi Stopped Dragging Heavy Mop Buckets Up and Down Her House',
    storyText:
      'With two active children running around the sitting room in Abuja, Ngozi used to mop her tiled floor almost every day. Carrying a heavy bucket of soapy water around left dirty water lines and slippery wet floors where the kids almost fell twice.\n\nSince switching to the Boricart 3-in-1 Spray Mop, she fills the small attached bottle with water and Dettol, presses the handle trigger whenever she sees footprints or juice spills, and wipes the spot dry in under 30 seconds.\n\n"Zero bucket stress, zero dripping water, and the mop head turns under my sofa effortlessly," Ngozi said.',
    problem:
      'Carrying heavy buckets of dirty mop water hurts your back, wets the whole floor, and leaves slippery tiles that take forever to dry.',
    solution:
      'Fill the built-in 450ml tank once, press the handle trigger to spray just enough mist, and mop floors spotless and dry in under a minute.',
    benefits: [
      'No Heavy Bucket Needed: Built-in 450ml tank holds water and disinfectant to mop your whole flat.',
      'Dries Floors Quickly: Fine spray mist cleans tiles without leaving puddles or slippery spots.',
      'Turns 360 Degrees Easily: Reaches smoothly under sofas, beds, and tight dining corners.',
      'Washable Thick Mop Pads: Microfiber pads lift dust and oil well and can be washed over 100 times.',
      'Free Nationwide Delivery Included: Above ₦15,000, delivered free to your doorstep anywhere in Nigeria!',
    ],
    urgencyNotice:
      '⚡ CLEAN HOME DEAL: Say Goodbye to Heavy Mop Buckets • FREE Nationwide Doorstep Delivery Included!',
    timerHeadline: '🔥 PROMO OFFER EXPIRES IN:',
    timerHours: 24,
    guaranteeText:
      'Inspect the mop pole, spray bottle, and microfiber pads at your doorstep before paying! Backed by our 7-day free swap guarantee.',
    specifications:
      'Water Tank Size: 450ml Refillable Bottle | Weight: Lightweight 780g | Handle Material: Strong Aluminium Rod | Head Movement: Full 360-Degree Swivel | Pad Type: Washable Thick Microfiber Pad (Tile, Marble, Wood Safe)',
    usageInstructions:
      '1. Click the mop pole pieces together and snap on the microfiber cloth pad.\n2. Fill the 450ml bottle with clean water and a cap of your floor cleaner.\n3. Pull the handle trigger gently to spray mist ahead of the pad.\n4. Wipe smoothly across the floor, then pull off and wash the pad when done.',
    reviewsList: [
      {
        id: 'rev-mop-ng-1',
        author: 'Ngozi Okonkwo',
        location: 'Gwarinpa, Abuja',
        rating: 5,
        comment:
          'So lightweight and neat! My 9-year-old even uses it to clean juice spills in seconds because there is no heavy bucket to carry.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mop-ng-2',
        author: 'Ibrahim Sani',
        location: 'Barnawa, Kaduna',
        rating: 5,
        comment:
          'The spray trigger works very smoothly and the floor dries almost immediately—no slippery water anywhere.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mop-ng-3',
        author: 'Yinka Adewale',
        location: 'Magodo, Lagos',
        rating: 5,
        comment:
          'Turns nicely under our TV stand and bed where normal round mops cannot enter. Delivered free to Lagos.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mop-ng-4',
        author: 'Patience Edet',
        location: 'Calabar South, Cross River',
        rating: 5,
        comment:
          'Arrived in Calabar neatly packed. Paid on delivery after checking that the spray bottle was intact.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-mop-ng-1',
        question: 'Can I put Dettol or floor cleaner inside the water bottle?',
        answer:
          'Yes! Mix clean water with a small cap of your liquid floor disinfectant or cleaner. Avoid thick foaming soap that could block the spray nozzle.',
      },
      {
        id: 'faq-mop-ng-2',
        question: 'Can I wash and reuse the mop cloth?',
        answer:
          'Yes! Peel off the microfiber pad, wash it with water and soap in a basin or washing machine, dry it, and stick it back on.',
      },
      {
        id: 'faq-mop-ng-3',
        question: 'Will it work well on marble and glossy Nigerian tiles?',
        answer:
          'Yes, it is made especially for ceramic tiles, porcelain, marble, and wooden floors without scratching or leaving water marks.',
      },
      {
        id: 'faq-mop-ng-4',
        question: 'How fast is delivery to my city?',
        answer:
          'Doorstep delivery takes 1 to 4 business days across all 36 states & FCT Abuja—and delivery is FREE because this item is above ₦15,000!',
      },
    ],
  },

  'bori-powerbank-20k': {
    headline: 'Charge Your Laptop & Phones Fast During NEPA Blackouts — 20,000mAh 65W Power',
    shortDescription:
      'Heavy-duty 20,000mAh 65W fast-charging power bank with digital screen that powers Type-C laptops (MacBook, HP, Dell) and recharges smartphones up to 5 times.',
    description:
      'Do not let sudden power cuts or fuel costs stop your remote work or drain your phone when you need it most. The Boricart UltraPower 20,000mAh delivers full 65W Type-C fast power—strong enough to run your laptop cleanly—plus two USB fast ports for your phones and buds at the same time.\n\nThe clear digital percentage display tells you the exact battery left so you are never caught off guard, and it is flight-safe for trips within Nigeria or abroad.',
    storyHeadline: 'How David Kept Working Through a 14-Hour NEPA Cut Without Turning On His Generator',
    storyText:
      'Working remotely from Lagos, David used to panic whenever light went off right before a client Zoom call or when fuel prices jumped. Regular phone power banks could not power his laptop at all, leaving him stranded.\n\nHe ordered the Boricart UltraPower 20,000mAh 65W Power Bank. "The first evening light seized for 14 hours straight, I plugged my HP Type-C laptop and my phone into this power bank together," David shared. "My laptop stayed charged right through two long meetings and I still had enough juice left to keep my phone at 100%!"\n\nNow he saves serious fuel money every week and works confidently anywhere in Nigeria.',
    problem:
      'Sudden light cuts and expensive generator fuel ruin remote work calls and leave regular power banks unable to charge laptops or charge phones fast.',
    solution:
      'This 65W high-speed 20,000mAh power bank charges USB-C laptops at normal speed and refills your smartphones up to 5 full times quietly with zero fuel.',
    benefits: [
      '65W Laptop Fast Charging: Powers MacBook, HP, Dell, Lenovo, and other Type-C laptops smoothly.',
      'True 20,000mAh Battery: Recharges normal smartphones 4 to 5 times from one full charge.',
      'Exact Digital Battery Screen: See the real percentage number left on the front screen.',
      'Charge 3 Devices Together: 1 high-speed Type-C port plus 2 fast USB-A phone ports.',
      'Free Nationwide Delivery Included: Eligible for FREE doorstep delivery & Pay on Delivery!',
    ],
    urgencyNotice:
      '⚡ REMOTE WORK SAVER: 65W Laptop & Phone Power Bank • FREE Nationwide Doorstep Delivery Included!',
    timerHeadline: '🔥 FLASH DEAL ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Plug in your phone or laptop to test the 65W charge when our rider reaches your door before paying! Backed by our 7-day free swap guarantee.',
    specifications:
      'Battery Size: 20,000mAh (74Wh Flight Approved) | Type-C PD Output: Up to 65W Max (Laptop + Fast Phone) | USB-A Outputs: Dual 22.5W Quick Charge | Screen: Digital Battery % Screen | Safety: Built-in Surge & Heat Protection | Body: Strong Fire-Resistant Alloy Casing',
    usageInstructions:
      '1. Fully charge your power bank using a fast Type-C wall charger (takes around 2 hours with a 65W adapter).\n2. Plug your USB-C laptop cable into the PD port, or connect phones to any USB port.\n3. Double-press the side power button for gentle low-power mode when charging smartwatches or AirPods.',
    reviewsList: [
      {
        id: 'rev-pb-ng-1',
        author: 'David Olatunji',
        location: 'Victoria Island, Lagos',
        rating: 5,
        comment:
          'Charges my M2 MacBook Air at full speed without getting hot! Truly saved me from running gen every afternoon.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-pb-ng-2',
        author: 'Abdulrahman Yusuf',
        location: 'Lugbe, Abuja',
        rating: 5,
        comment:
          'Very solid weight and real 20,000mAh capacity. Gives my iPhone 14 four full charges and still charges my friend’s Samsung.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-pb-ng-3',
        author: 'Chiamaka Okafor',
        location: 'GRA, Port Harcourt',
        rating: 5,
        comment:
          'Even carried it on Air Peace flight without any issue at security because it is 74Wh. The digital percentage screen is super accurate.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-pb-ng-4',
        author: 'Kolawole Balogun',
        location: 'Bodija, Ibadan',
        rating: 5,
        comment:
          'Tested it on my HP Envy right when the courier delivered it in Ibadan before paying. Genuine 65W fast charging!',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-pb-ng-1',
        question: 'Will it really charge my laptop?',
        answer:
          'Yes! As long as your laptop supports USB-C charging (like MacBook, HP Spectre/Envy, Dell XPS/Latitude, Lenovo ThinkPad), the 65W Type-C port powers and charges it at full speed.',
      },
      {
        id: 'faq-pb-ng-2',
        question: 'How many times can it charge a normal phone?',
        answer:
          'It holds a real 20,000mAh battery, which gives most phones 4 to 5 full charges from low battery.',
      },
      {
        id: 'faq-pb-ng-3',
        question: 'Can I take it inside an aeroplane?',
        answer:
          'Yes! At 74Wh, it meets both local Nigerian and international airline carry-on battery rules.',
      },
      {
        id: 'faq-pb-ng-4',
        question: 'Can I test it with my phone/laptop on delivery?',
        answer:
          'Yes! Test it right when our courier hands it to you at your doorstep before paying, with FREE nationwide doorstep delivery.',
      },
    ],
  },

  'bori-smart-sensor-bin': {
    headline: 'Wave Your Hand & Trash Bin Opens By Itself — Zero Flies, Zero Smell, Zero Mess',
    shortDescription:
      'Hygienic 15L touchless trash bin that opens automatically when your hand or knee moves near, seals tightly to block kitchen smells and flies, and charges via USB.',
    description:
      'Stop touching a dirty dustbin cover with raw-meat or oily hands while cooking. The Boricart Touchless Motion Sensor Smart Trash Bin opens its lid in 0.3 seconds the moment your hand or knee comes near, then closes gently on its own after 5 seconds.\n\nIts tight lid seals inside smells so flies, ants, and cockroaches stay out of your kitchen or toilet—and one USB charge runs for 2 to 3 months without buying dry batteries.',
    storyHeadline: 'How Amaka Kept Her Kitchen Fresh & Fly-Free Without Ever Touching the Dustbin Lid',
    storyText:
      'Every time Amaka cooked stew or chopped fish in her Lekki kitchen, she hated touching her old foot-pedal bin—the pedal broke twice and flies always buzzed around the cracked cover.\n\nSince placing the Boricart 15L Smart Sensor Bin beside her kitchen island, she just waves her hand or taps her knee near the sensor while carrying peelings, and the lid flips open quietly. Five seconds after she moves back, it closes tightly all by itself!\n\n"Zero dirty lid stains, no flies hanging around the kitchen, and my kids actually throw their wrappers inside now because they love waving at it," Amaka smiled.',
    problem:
      'Touching dirty trash bin lids spreads germs onto clean food, while broken pedals and loose covers let foul waste smells, flies, and cockroaches take over the kitchen.',
    solution:
      'Just wave your hand or move your knee near the sensor—the lid opens silently in 0.3 seconds and seals tight again after 5 seconds to lock in odors.',
    benefits: [
      '100% Hands-Free Hygiene: Wave your hand or knee near the sensor to drop trash cleanly.',
      'Blocks Kitchen Smell & Flies: Tight-fitting lid keeps bad smells trapped inside and pests out.',
      'Soft Quiet Close: Lid lowers smoothly without loud banging sounds.',
      'Stay-Open Button Mode: Tap the hold button when peeling yams or cleaning up big meals.',
      '2–3 Months Per USB Charge: Rechargeable battery inside—plus FREE nationwide delivery included!',
    ],
    urgencyNotice:
      '⚡ CLEAN KITCHEN UPGRADE: Touchless Odor-Lock Smart Bin (15L) • FREE Nationwide Doorstep Delivery Included!',
    timerHeadline: '🔥 SPECIAL OFFER ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Wave your hand to test the automatic lid when the rider delivers to your doorstep before paying! Backed by our 7-day free swap guarantee.',
    specifications:
      'Capacity: 15 Liters | Sensor Speed: Opens in 0.3 seconds (15–25cm reach) | Auto-Close: 5 seconds after stepping away | Power: Built-in USB-C Rechargeable Battery (lasts 2–3 months per charge) | Best For: Kitchens, Bedrooms, Bathrooms, Clinics & Offices',
    usageInstructions:
      '1. Charge the lid unit for 3 hours with the included USB cable.\n2. Fit your normal black nylon trash bag neatly inside the inner ring.\n3. Switch the power button ON under the lid.\n4. Wave your hand above the sensor to open, or press the touch button to keep the lid open while cooking.',
    reviewsList: [
      {
        id: 'rev-bin-ng-1',
        author: 'Amaka Okafor',
        location: 'Lekki Phase 1, Lagos',
        rating: 5,
        comment:
          'Makes my kitchen look so neat and expensive! Best part is zero flies and no touching dirty bin covers when cutting chicken.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-bin-ng-2',
        author: 'Dr. Musa Ibrahim',
        location: 'Wuse, Abuja',
        rating: 5,
        comment:
          'Bought two for my dental clinic consultation rooms. Very clean, quiet lid movement, and USB rechargeable means no buying AA batteries.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-bin-ng-3',
        author: 'Ebele Nnadi',
        location: 'GRA, Enugu',
        rating: 5,
        comment:
          '15L size is just right for family kitchen without smelling up the place. Arrived safely in Enugu with free delivery.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-bin-ng-4',
        author: 'Funmilayo Lawal',
        location: 'Ikeja, Lagos',
        rating: 5,
        comment:
          'Tested the sensor at my gate with the dispatch rider before paying. Works in split seconds every single time.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-bin-ng-1',
        question: 'Can I use normal market nylon trash bags inside it?',
        answer:
          'Yes! Regular medium black trash bags fit cleanly around the inner ring so the bag stays hidden when the lid closes.',
      },
      {
        id: 'faq-bin-ng-2',
        question: 'What if I am peeling yam or cleaning and want the lid to stay open?',
        answer:
          'Simply tap the OPEN button on the lid top once and it stays open until you tap it again to close.',
      },
      {
        id: 'faq-bin-ng-3',
        question: 'How often do I need to charge it?',
        answer:
          'One full USB charge lasts around 2 to 3 months of normal daily kitchen or room use.',
      },
      {
        id: 'faq-bin-ng-4',
        question: 'Is delivery free to my state?',
        answer:
          'Yes! Because this bin is above ₦15,000, Boricart covers 100% of your doorstep delivery fee anywhere in Nigeria.',
      },
    ],
  },

  'bc-1796882084143': {
    headline: 'Soothe Tired Eyes, Ease Under-Eye Puffiness & Relax Fast After Long Screen Hours',
    shortDescription:
      'Gentle handheld eye roller massager that cools and relaxes tired, strained eyes from phones and laptops while helping smooth under-eye bags and dark circles.',
    description:
      'Spend long hours staring at your phone, laptop, or driving in sunny traffic? Your eyes carry the stress—showing up as heavy tired eyelids, morning puffiness, and dull under-eye lines.\n\nThe EELHOE Eyes Vision Massager Roller glides smoothly around your eye bone with a soothing massage touch that relaxes tight eye muscles, wakes up tired skin, and helps your eye cream or serum sink in better—at home, in the office, or while traveling.',
    storyHeadline: 'How Chioma Relieved Her Tired Screen Eyes & Under-Eye Bags in 5 Minutes a Day',
    storyText:
      'Working on Excel sheets all day in Victoria Island and scrolling her phone every night left Chioma with heavy, aching eyes and noticeable under-eye puffiness every morning before work.\n\nShe started rolling the EELHOE Eyes Vision Massager Roller gently around her eye area for five minutes every night and morning with her moisturizer. "The soothing massage feeling around my eyes brings instant relief after long laptop hours," she shared. "Within two weeks, my eyes looked fresher, less swollen in the mornings, and my under-eye cream stopped sitting wasted on top of my skin."\n\nNow she keeps it right inside her handbag for quick relief anytime.',
    problem:
      'Long hours on phones and laptops leave your eyes feeling heavy, strained, and tired—causing puffy morning under-eye bags and dull tired-looking skin around the eyes.',
    solution:
      'The EELHOE Eyes Vision Massager Roller gives a gentle, relaxing roll-on massage around the eye area to calm eye tiredness, ease puffiness, and refresh your look in minutes.',
    benefits: [
      'Calms Tired Screen Eyes: Relaxes strained eye muscles after long phone, TV, or laptop hours.',
      'Reduces Morning Eye Puffiness: Gentle rolling helps smooth swollen under-eye bags quickly.',
      'Boosts Your Eye Cream: Helps serums and moisturizers soak in better without pulling delicate skin.',
      'Gentle & Safe Around Eyes: Smooth roller head glides lightly without tugging or scratching.',
      'Fits Inside Your Handbag: Compact everyday design you can use at home, office, or during trips.',
    ],
    urgencyNotice:
      '⚡ SELF-CARE DEAL: Refresh Tired Eyes in 5 Minutes Daily • Pay on Delivery Across Nigeria! Free delivery above ₦15,000.',
    timerHeadline: '🔥 SPECIAL BEAUTY OFFER ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Open and check your EELHOE Eye Massager Roller at your doorstep anywhere in Nigeria before paying! Includes our 7-day free swap guarantee if anything arrives damaged.',
    specifications:
      'Category: Beauty & Eye Care | Target Area: Under-eyes, eyelids & brow bone | Texture Feel: Smooth soothing roller head | Use With: Clean skin, eye serum, or face cream | Care: Wipe roller clean with tissue after use',
    usageInstructions:
      '1. Wash your face cleanly and apply a tiny drop of eye serum or light cream under each eye (optional).\n2. Roll the massager head gently from the inner corner of your under-eye outward toward your temple.\n3. Repeat 5 to 8 gentle strokes around each eye morning and night, then wipe the roller clean.',
    reviewsList: [
      {
        id: 'rev-eelhoe-ng-1',
        author: 'Chioma Okonkwo',
        location: 'Victoria Island, Lagos',
        rating: 5,
        comment:
          'Feels so soothing after staring at my laptop all day! My morning under-eye puffiness reduced noticeably within the first week.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-eelhoe-ng-2',
        author: 'Amina Garba',
        location: 'Wuse 2, Abuja',
        rating: 5,
        comment:
          'Very gentle on the skin around my eyes—doesn’t pull or pinch. I paid on delivery in Abuja after checking it properly.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-eelhoe-ng-3',
        author: 'Toluwani Adesina',
        location: 'Ikeja, Lagos',
        rating: 5,
        comment:
          'Bought two—one for me and one for my mum. Simple to use every night while watching TV and helps my eye cream absorb well.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-eelhoe-ng-4',
        author: 'Ijeoma Eze',
        location: 'Owerri, Imo',
        rating: 5,
        comment:
          'Neat packaging and fast delivery to Owerri. My eyes feel way more relaxed before I sleep now.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-eelhoe-ng-1',
        question: 'Does it hurt or pull the soft skin under my eyes?',
        answer:
          'Not at all! The smooth roller head glides gently along your under-eye bone without pulling or scratching delicate skin.',
      },
      {
        id: 'faq-eelhoe-ng-2',
        question: 'Should I use it with cream or on dry skin?',
        answer:
          'You can use it on clean dry skin for quick eye relaxation, or roll it over your normal eye serum/moisturizer so it sinks in smoothly.',
      },
      {
        id: 'faq-eelhoe-ng-3',
        question: 'How long should I massage my eyes each day?',
        answer:
          'Just 3 to 5 minutes every morning and night is enough to relax tired eyes and reduce puffiness.',
      },
      {
        id: 'faq-eelhoe-ng-4',
        question: 'Can I check the parcel before paying?',
        answer:
          'Yes! We deliver nationwide across all 36 states + FCT Abuja with Pay on Delivery. Orders above ₦15,000 get free delivery.',
      },
    ],
  },

  'bc-1796881102153': {
    headline: 'Fade Stubborn Dark Spots, Pimple Marks & Uneven Tone Gently — Look Brighter Naturally',
    shortDescription:
      'Rich 30g dark-spot and freckle removal cream formulated to help fade stubborn pimple marks, sun spots, and dark patches while keeping your face soft and moisturized.',
    description:
      'Tired of old pimple spots, sun dark patches, and uneven facial tone making you hide behind heavy makeup or filters? MOOYAM Dark Spot Removal Whitening Freckle Cream (30g) works gently into your skin each morning and night to fade stubborn dark marks, melasma patches, and uneven tone.\n\nUnlike harsh bleaching creams that peel, burn, or turn skin red, its smooth moisturizing cream sinks in cleanly without leaving greasy oil or sticky shine—leaving your face softer, clearer, and more even-toned.',
    storyHeadline: 'How Zainab Faded Old Pimple Spots & Sun Patches Without Harsh Bleaching',
    storyText:
      'For over two years, Zainab in Abuja struggled with dark marks left behind on her cheeks after every breakout, plus darker patches around her forehead from walking in the afternoon sun. She tried strong mixing creams once and stopped immediately when her cheeks started peeling and burning.\n\nA skincare friend recommended MOOYAM Dark Spot Removal Cream (30g). "It felt like a smooth, light face cream with zero burning or redness," Zainab said. "By week three, those old dark pimple spots on my cheeks had faded right down and my whole face matched cleanly without heavy foundation!"\n\nNow she goes out comfortably with just lip gloss and light sunscreen.',
    problem:
      'Old pimple marks, dark sun patches, and uneven skin tone take forever to clear—while harsh bleaching creams peel, burn, and spoil natural skin.',
    solution:
      'MOOYAM 30g Dark Spot Cream gently targets stubborn dark spots and uneven patches while deeply moisturizing your skin so your face looks clear, smooth, and even without harsh peeling.',
    benefits: [
      'Targets Stubborn Dark Spots: Helps fade old pimple marks, freckles, and sun-darkened patches.',
      'Evens Out Skin Tone Smoothly: Brings dull uneven areas back to a clear, balanced glow.',
      'Gentle Non-Greasy Feel: Sinks right into your face without heavy oiliness or burning.',
      'Softens & Hydrates Daily: Works as a gentle nourishing cream for morning and bedtime care.',
      'Check Sealed Jar Before Paying: Delivered nationwide with Pay on Delivery across Nigeria.',
    ],
    urgencyNotice:
      '⚡ SKINCARE OFFER: Authentic MOOYAM 30g Dark Spot Cream • Pay on Delivery Nationwide! Free delivery above ₦15,000.',
    timerHeadline: '🔥 LIMITED SKINCARE DEAL ENDS IN:',
    timerHours: 24,
    guaranteeText:
      'Check the sealed 30g MOOYAM jar with your own eyes when the courier arrives before paying! Backed by our 7-day free swap guarantee if damaged in transit.',
    specifications:
      'Net Weight: 30g Sealed Jar | Skin Category: Face & Dark Spot Care | Texture: Smooth Light Moisturizing Cream | Target Areas: Dark pimple marks, freckles, sun patches & uneven tone | Suitable For: Normal, dry & combination skin',
    usageInstructions:
      '1. Wash your face cleanly with mild soap and pat dry with a clean towel.\n2. Dot a small amount of MOOYAM cream onto your dark spots or evenly across your face.\n3. Massage gently with clean fingertips until absorbed—use morning and night (pair with sunscreen during sunny hours for best results).',
    reviewsList: [
      {
        id: 'rev-mooyam-ng-1',
        author: 'Zainab Abdullahi',
        location: 'Garki, Abuja',
        rating: 5,
        comment:
          'Zero burning, zero peeling! The dark pimple marks on both cheeks started fading neatly from week 3. Very happy with this cream.',
        date: 'Yesterday',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mooyam-ng-2',
        author: 'Chidinma Nwankwo',
        location: 'Lekki, Lagos',
        rating: 5,
        comment:
          'Love how light it feels on my face—doesn’t make me sweat or look oily in Lagos heat. Delivered sealed as shown.',
        date: '3 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mooyam-ng-3',
        author: 'Toyin Adebayo',
        location: 'Akure, Ondo',
        rating: 5,
        comment:
          'Helped clear the dark sun patches on my forehead smoothly. Arrived in Akure in 3 days and I checked the seal before paying.',
        date: '5 days ago',
        verifiedBuyer: true,
      },
      {
        id: 'rev-mooyam-ng-4',
        author: 'Grace Okafor',
        location: 'GRA, Port Harcourt',
        rating: 5,
        comment:
          'Ordered 2 jars so delivery was free. Genuine MOOYAM cream and makes my skin feel so soft.',
        date: '1 week ago',
        verifiedBuyer: true,
      },
    ],
    faqsList: [
      {
        id: 'faq-mooyam-ng-1',
        question: 'Will it burn or peel my face like harsh bleaching creams?',
        answer:
          'No! It is a gentle cream made to fade dark marks smoothly while keeping your skin soft and hydrated without harsh peeling.',
      },
      {
        id: 'faq-mooyam-ng-2',
        question: 'How soon do people start seeing changes on dark spots?',
        answer:
          'Most users begin noticing fresher, lighter spots within 2 to 4 weeks of consistent morning and night use.',
      },
      {
        id: 'faq-mooyam-ng-3',
        question: 'Can men also use it for dark razor or acne spots?',
        answer:
          'Yes! It works well for both women and men dealing with dark pimple marks, sun spots, or razor bump discoloration.',
      },
      {
        id: 'faq-mooyam-ng-4',
        question: 'Can I inspect the jar when delivered before paying?',
        answer:
          'Yes! You pay ₦0 upfront. Inspect your sealed jar when the courier arrives at your doorstep, and get free delivery on orders above ₦15,000.',
      },
    ],
  },
};

// Backfill description-only map for products that already have custom tailored Nigerian-English sales pages
export const DESCRIPTION_ONLY_BACKFILL_BY_ID: Record<string, string> = {
  'bc-1796941482474':
    'Stop walking around dark hallways, bedrooms, and staircases during NEPA light cuts or paying extra electricity bills for bulbs that stay on all night. This Boricart Body Motion Sensor Rechargeable Smart Night Light turns on automatically the moment it senses body movement in the dark and switches off on its own 20 seconds after you leave.\n\nIt comes with a peel-and-stick magnetic plate so you can mount it inside wardrobes, beside beds, along stairs, or in kitchen cabinets in seconds—no wires, no electrician, and easy USB recharging.',
  'bc-1796942394100':
    'Turn any ordinary bedroom, parlour, birthday gathering, or shop into a colorful party atmosphere in seconds without hiring a DJ or buying heavy lighting gear. Just switch off your regular socket, screw in this Boricart Rotating Colorful Stage Effect LED Lamp Bulb, and flip the switch back on.\n\nIts 360-degree spinning dome throws bright red, green, and blue moving patterns across your ceiling and walls while using low LED power that runs safely on generator, inverter, or normal power.',
};

export const PRE_WRITTEN_PRODUCT_ID_SET = new Set<string>(
  Object.keys(PRE_WRITTEN_PRODUCT_COPY_BY_ID)
);

/**
 * Safely upgrades a product whose saved sales copy is still old untouched generic boilerplate,
 * stiff pre-human-language text, or missing description—NEVER touching images, video, prices,
 * costPrice, stock, delivery settings, pixels, or custom human-written edits.
 */
export function upgradeUnmodifiedGenericProduct(product: Product): Product {
  if (!product || !product.id) return product;

  // Fill missing detailed description for products that already had natural AI copy saved
  const descOnly = DESCRIPTION_ONLY_BACKFILL_BY_ID[product.id];
  if (descOnly && (!product.description || product.description.trim().length < 25)) {
    return {
      ...product,
      description: descOnly,
    };
  }

  const patch = PRE_WRITTEN_PRODUCT_COPY_BY_ID[product.id];
  if (!patch) return product;

  const audit = auditProductSalesCopy(product, PRE_WRITTEN_PRODUCT_ID_SET);
  if (!audit.needsRewrite) return product;

  // Respect manually added reviews if admin flagged customReviewsManaged
  const keepCustomReviews =
    Boolean(product.salesPageConfig?.customReviewsManaged) &&
    Array.isArray(product.reviewsList) &&
    product.reviewsList.length > 0;

  return {
    ...product,
    headline: patch.headline,
    shortDescription: patch.shortDescription,
    description: patch.description,
    storyHeadline: patch.storyHeadline,
    storyText: patch.storyText,
    problem: patch.problem,
    solution: patch.solution,
    benefits: patch.benefits,
    urgencyNotice: patch.urgencyNotice,
    timerHeadline: patch.timerHeadline,
    timerHours: patch.timerHours,
    guaranteeText: patch.guaranteeText,
    specifications: patch.specifications,
    usageInstructions: patch.usageInstructions,
    reviewsList: keepCustomReviews ? product.reviewsList : patch.reviewsList,
    faqsList: patch.faqsList,
  };
}
