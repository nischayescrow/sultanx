import { Test, TestingModule } from '@nestjs/testing';
import { CarController } from './car.controller';
import { CarService } from './car.service';

describe('CarController', () => {
  let controller: CarController;
  const carService = {
    create: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    search: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CarController],
      providers: [{ provide: CarService, useValue: carService }],
    }).compile();

    controller = module.get<CarController>(CarController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('create passes the body to the service', async () => {
    carService.create.mockResolvedValue({ message: 'ok' });
    const dto = { name: 'Drift Racer', assetId: 101 };

    await expect(controller.createCar(dto)).resolves.toEqual({ message: 'ok' });
    expect(carService.create).toHaveBeenCalledWith(dto);
  });

  it('findall turns the all flag into a boolean', async () => {
    carService.findAll.mockResolvedValue({ data: [] });

    await controller.findAllCar(10, 0, 'true');
    await controller.findAllCar(10, 0);

    expect(carService.findAll).toHaveBeenNthCalledWith(1, 10, 0, true);
    expect(carService.findAll).toHaveBeenNthCalledWith(2, 10, 0, false);
  });

  it('search without text lists all, with text searches', async () => {
    carService.findAll.mockResolvedValue({ data: [] });
    carService.search.mockResolvedValue({ data: [] });

    await controller.searchCar('', 10, 0);
    expect(carService.findAll).toHaveBeenCalledWith(10, 0);
    expect(carService.search).not.toHaveBeenCalled();

    await controller.searchCar('drift', 10, 0);
    expect(carService.search).toHaveBeenCalledWith('drift', 10, 0);
  });

  it('find, update and delete pass the id through', async () => {
    carService.findById.mockResolvedValue({ data: {} });
    carService.updateById.mockResolvedValue({ message: 'ok' });
    carService.deleteById.mockResolvedValue({ message: 'ok' });

    await controller.findOneCar('c1');
    await controller.updateCar('c1', { name: 'New' });
    await controller.removeCar('c1');

    expect(carService.findById).toHaveBeenCalledWith('c1');
    expect(carService.updateById).toHaveBeenCalledWith('c1', { name: 'New' });
    expect(carService.deleteById).toHaveBeenCalledWith('c1');
  });
});
