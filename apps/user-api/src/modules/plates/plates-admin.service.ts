import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClockService } from '../clock/clock.service';
import { parsePlate } from './plate-id';
import { nextDropWindow, overlapsCarDrop } from './plate-pricing';
import { PlatesRepository } from './plates.repository';
import { PlatesService } from './plates.service';
import type { DropPlate } from './schemas/plate.schema';
import type { CreateDropDto, SetSegmentDto } from './dto/plates.dto';

/**
 * Live-ops plate config (Number Plate Economy #21, #23–#28): segments and
 * Plate Drop Days. Crown releases live in the plate-auction admin routes.
 */
@Injectable()
export class PlatesAdminService {
  constructor(
    private readonly repo: PlatesRepository,
    private readonly plates: PlatesService,
    private readonly clock: ClockService,
  ) {}

  /** #21: a shop-class plate to Direct buy or Crown; never an owned one. */
  async setSegment(dto: SetSegmentDto, by: string | null) {
    const p = parsePlate(dto);
    const [card] = await this.plates.cards([p], null);
    if (card.status === 'taken') {
      throw new ConflictException({
        code: 'PLATE_OWNED',
        message: 'This plate has an owner',
      });
    }
    if (card.tag === 'Crown' && dto.segment !== 'crown') {
      throw new BadRequestException({
        code: 'CROWN_LIST',
        message: 'Crown-list plates stay Crown',
      });
    }
    if (card.segment === 'edition') {
      throw new ConflictException({
        code: 'IN_DROP',
        message: 'This plate is in a Plate Drop Day',
      });
    }
    await this.repo.setSegment(p.key, dto.segment, null, by);
    return { data: (await this.plates.cards([p], null))[0] };
  }

  async listDrops(limit = 30) {
    return {
      data: await this.repo.listDrops(Math.min(Math.max(limit, 1), 200)),
    };
  }

  /**
   * #23–#28. Every plate must be a Direct-buy plate nobody owns and never
   * dropped before; each ladder covers exactly its copies with prices that
   * never fall; the window never covers the Thursday 8 PM car drop and never
   * overlaps another drop.
   */
  async createDrop(dto: CreateDropDto, by: string | null) {
    const cfg = await this.plates.platesConfig();
    const now = this.clock.now();
    const def = nextDropWindow(now, cfg.drop_day);
    const startsAt = dto.startsAt ?? def.startsAt;
    const hours = dto.windowHours ?? cfg.drop_day.window_hours;
    const endsAt = new Date(startsAt.getTime() + hours * 3600_000);
    if (startsAt <= now) {
      throw new BadRequestException({
        code: 'DROP_IN_PAST',
        message: 'A drop starts in the future',
      });
    }
    if (overlapsCarDrop(startsAt, endsAt)) {
      throw new BadRequestException({
        code: 'CAR_DROP_OVERLAP',
        message: 'Never over the Thursday 8 PM car drop',
      });
    }
    if (await this.repo.overlappingDrop(startsAt, endsAt)) {
      throw new ConflictException({
        code: 'DROP_OVERLAP',
        message: 'Another Plate Drop Day overlaps',
      });
    }

    const ids = dto.plates.map((p) => parsePlate(p));
    const keys = ids.map((p) => p.key);
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException({
        code: 'DUPLICATE_PLATE',
        message: 'A plate is listed twice',
      });
    }
    const cards = await this.plates.cards(ids, null);
    const bad = cards.filter(
      (c) => c.segment !== 'direct' || c.status !== 'available',
    );
    if (bad.length) {
      throw new BadRequestException({
        code: 'NOT_DIRECT',
        message: `Only unowned Direct-buy plates can drop: ${bad.map((c) => c.display).join(', ')}`,
      });
    }
    const before = await this.repo.droppedBefore(keys);
    if (before.length) {
      throw new ConflictException({
        code: 'DROPPED_BEFORE',
        message: `Dropped before: ${before.join(', ')}`,
      });
    }

    const plates: DropPlate[] = dto.plates.map((d, i) => {
      const sum = d.ladder.reduce((n, s) => n + s.copies, 0);
      if (sum !== d.copies) {
        throw new BadRequestException({
          code: 'LADDER_COPIES',
          message: `${ids[i].display}: ladder covers ${sum} copies, not ${d.copies}`,
        });
      }
      for (let s = 1; s < d.ladder.length; s++) {
        if (d.ladder[s].price < d.ladder[s - 1].price) {
          throw new BadRequestException({
            code: 'LADDER_FALLS',
            message: `${ids[i].display}: the price ladder never falls`,
          });
        }
      }
      return {
        key: ids[i].key,
        country: ids[i].country,
        code: ids[i].code,
        number: ids[i].number,
        display: ids[i].display,
        copies: d.copies,
        ladder: d.ladder.map((s) => ({ copies: s.copies, price: s.price })),
        featured: d.featured ?? i,
        sold: 0,
      };
    });

    const drop = await this.repo.insertDrop({
      startsAt,
      endsAt,
      plates,
      cancelled: false,
      createdBy: by,
    });
    for (const p of plates) {
      await this.repo.setSegment(p.key, 'edition', String(drop._id), by);
    }
    return { data: drop };
  }

  /** Pull a drop before it opens; its plates go back to Direct buy. */
  async cancelDrop(id: string) {
    const drop = await this.repo.cancelDrop(id, this.clock.now());
    if (!drop) throw new NotFoundException('DROP_NOT_FOUND_OR_OPEN');
    for (const p of drop.plates) await this.repo.clearSegment(p.key);
    return { data: drop };
  }
}
