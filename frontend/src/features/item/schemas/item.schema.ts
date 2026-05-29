import * as z from "zod";

export const ItemType = [
  // player identity
  "character",
  "name_card",
  "name_frame",
  "photo",
  "photo_frame",
  "player_title",
  "aura",
  "badge",

  //Car accesories
  "exhaust_fx",
  "neon_underglow",
  "number_plate_decoration",
  "number_plate_number",
  "car_model",
  "car_skin",
  "decal",
  "drift_trail",
  "engine_sound_pack",
  "horn_sound",
  "tire_smoke",

  //other
  "emote_2d",
  "post_match_stamp",
  "companion",
  "sticker_pack",
];

export const ItemRarity = ["common", "rare", "epic", "legendary", "mythic"];

// Add Mode schema
export const AddItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required!"),
  type: z
    .string()
    .trim()
    .min(1, "Item type is required!")
    .refine((val) => ItemType.includes(val), { error: "Invalid item type!" }),
  rarity: z
    .string()
    .trim()
    .min(1, "Item rarity is required!")
    .refine((val) => ItemRarity.includes(val), {
      error: "Invalid item rarity!",
    }),
  description: z.string().trim().optional(),
});

export type AddItemSchemaType = z.infer<typeof AddItemSchema>;

// Edit user schema
export const EditItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required!").optional(),
  type: z
    .string()
    .trim()
    .min(1, "Item type is required!")
    .refine((val) => ItemType.includes(val), { error: "Invalid item type!" })
    .optional(),
  rarity: z
    .string()
    .trim()
    .min(1, "Item rarity is required!")
    .refine((val) => ItemRarity.includes(val), {
      error: "Invalid item rarity!",
    })
    .optional(),
  description: z.string().trim().optional(),
  isActive: z.boolean().optional(),
});

export type EditItemSchemaType = z.infer<typeof EditItemSchema>;
