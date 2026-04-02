import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  CarInventoy,
  CarInventoyDocument,
} from '../schema/car-inventory.schema';
import { CreateCarInventoryDto } from '../dto/create-car-inventory.dto';

@Injectable()
export class CarInvetoryRepository {
  constructor(
    @InjectModel(CarInventoy.name)
    private carInvetoryModel: Model<CarInventoyDocument>,
  ) {}

  async create(data: CreateCarInventoryDto): Promise<CarInventoyDocument> {
    const carInvetory = new this.carInvetoryModel(data);
    return await carInvetory.save();
  }

  async findById(id: string): Promise<CarInventoyDocument | null> {
    const findInvetory = await this.carInvetoryModel.findOne({ _id: id });

    return findInvetory;
  }

  async findByUserId(user_id: string): Promise<CarInventoyDocument | null> {
    const findInvetory = await this.carInvetoryModel.findOne({
      user_id,
    });

    return findInvetory;
  }

  async findAll(): Promise<CarInventoyDocument[]> {
    return await this.carInvetoryModel.find({});
  }

  async update(
    id: string,
    data: Partial<CarInventoyDocument>,
  ): Promise<CarInventoyDocument | null> {
    const findInvetory = await this.findById(id);

    if (!findInvetory) {
      return null;
    }

    const updatedMatchHistory = await this.carInvetoryModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    // console.log('updatedMatchHistory: ', updatedMatchHistory);

    return updatedMatchHistory;
  }

  async delete(id: string): Promise<CarInventoyDocument | null> {
    return await this.carInvetoryModel.findByIdAndDelete(id);
  }
}
