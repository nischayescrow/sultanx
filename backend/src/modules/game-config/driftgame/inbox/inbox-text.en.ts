// Copied from DriftGame backend/src/i18n/en/inbox.json by `npm run config:sync`. Do not edit here.
/* eslint-disable */
export const INBOX_TEXT_EN: Readonly<
  Record<string, Readonly<Record<string, { title?: string; body?: string }>>>
> = {
  "receipt": {
    "rg_pack": {
      "title": "Purchase delivered",
      "body": "{pack_name} is yours. Receipt {order_id}: {price}."
    },
    "battle_pass_premium": {
      "title": "Battle Pass Premium unlocked",
      "body": "Your Premium track is open. Every Premium reward you have already reached is now in your collection."
    },
    "member_car": {
      "title": "Your member car has arrived",
      "body": "{car_name} with its full {kit_count}-item kit is in your garage."
    },
    "subscription": {
      "title": "Purchase delivered",
      "body": "{item_name} is yours. Receipt {receipt_no}: {price}."
    }
  },
  "refund": {
    "rg_pack": {
      "title": "Purchase refunded",
      "body": "{store} refunded your {pack_name}. {rg_amount} RG has been removed from your balance."
    },
    "rg_pack_negative": {
      "title": "Purchase refunded",
      "body": "{store} refunded your {pack_name}. {rg_amount} RG has been removed from your balance. Your balance is now {balance_rg} RG. Your next Royal Gold purchase covers this first."
    },
    "vip": {
      "title": "Purchase refunded",
      "body": "{store} refunded your VIP membership. This term's VIP perks and member items have been removed."
    }
  },
  "subscription_renewal": {
    "vault": {
      "title": "{sku_name} renewed",
      "body": "Your {sku_name} renewed for {term}. Receipt {receipt_no} is in your Inbox."
    },
    "vip": {
      "title": "{sku_name} renewed",
      "body": "Your {sku_name} renewed for {term}. Receipt {receipt_no} is in your Inbox."
    }
  },
  "subscription_lapse": {
    "default": {
      "title": "{sku_name} has ended",
      "body": "{sku_name} ended on {end_date}. Everything you own stays yours. {lapse_effect}"
    }
  },
  "auction_result": {
    "won": {
      "title": "You won {plate_no}",
      "body": "The plate is in your Garage."
    }
  },
  "auction_refund": {
    "default": {
      "title": "Bid refunded · {plate_no}",
      "body": "Your bid was passed. Your Royal Gold is back in your balance."
    }
  },
  "treasury_statement": {
    "default": {
      "title": "Treasury Statement",
      "body": "{text}"
    }
  },
  "support_reply": {
    "default": {
      "title": "Support replied · Ticket #{ticket_no}",
      "body": "{text}"
    }
  },
  "season_results": {
    "default": {
      "title": "Season {season_no} results",
      "body": "Rewards you earned stay with you."
    }
  },
  "data_export_ready": {
    "default": {
      "title": "Your data is ready",
      "body": "Your Sultan X data export is ready. Open this message to download it."
    }
  },
  "admin_notice": {
    "default": {
      "title": "A note from the Sultan X team",
      "body": "{text}"
    },
    "titled": {
      "title": "{title}",
      "body": "{text}"
    }
  },
  "season_ending": {
    "default": {
      "title": "Season ends in {days_left} days",
      "body": "Ranks soft-reset at season end. Climb as high as you can before it does."
    }
  },
  "redrop_vote": {
    "default": {
      "title": "Your vote won",
      "body": "{item_name} is back in the Store this Thursday."
    }
  },
  "rental_expiring": {
    "default": {
      "title": "Keep your build",
      "body": "{car_name} rental ends in {hours_left}h. Buy now and every mod you made stays."
    }
  },
  "member_car": {
    "default": {
      "title": "Your member car has arrived",
      "body": "{car_name} with its full {kit_count}-item kit is in your garage."
    }
  },
  "earned_edition": {
    "default": {
      "title": "{ee_name}: built, not bought",
      "body": "New Earned Edition. {price_rc} RC. No shortcut exists."
    }
  },
  "tournament": {
    "registration": {
      "title": "{cup_name}: registration open",
      "body": "Free entry. Register before {reg_close}. Each bracket round stays open 48 h."
    },
    "round_open": {
      "title": "{round_name} is open",
      "body": "Play your match vs {rival_name} any time before {round_close}."
    }
  },
  "bp_grace": {
    "default": {
      "title": "Grace week is open",
      "body": "Season {season_no} pass stays purchasable for 7 days. Same prices, no new BPXP - catch-up only, as promised."
    }
  },
  "username_moderated": {
    "default": {
      "title": "Your Username was changed",
      "body": "Moderation changed your Username to {new_name} (reason: {category}). You can pick a new one with a Rename Card."
    }
  },
  "crew_name_moderated": {
    "default": {
      "title": "Your crew name was changed",
      "body": "Moderation removed your crew name (reason: {category}). Your crew is now {crew_name}. Rename it once for free in Crew › Settings."
    }
  },
  "crew_digest": {
    "default": {
      "title": "Crew weekly",
      "body": "{crew_name}: top drift {dp} by {name}."
    }
  },
  "match_voided": {
    "default": {
      "title": "Match not counted",
      "body": "A match was not counted due to a validation issue. Its results and match rewards were removed."
    }
  },
  "match_corrected": {
    "default": {
      "title": "Match result corrected",
      "body": "A past match was reviewed. Your result was corrected to a win and the missing rewards were added."
    }
  },
  "level_reward": {
    "default": {
      "title": "Your Level {level} reward is here",
      "body": "{item_name} is now in your Garage."
    }
  }
};
