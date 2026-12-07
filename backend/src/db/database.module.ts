import { Global, Module } from '@nestjs/common';
import { Sequelize } from 'sequelize';
import { Game, initGameModel } from './models/game.model';
import { GamePlayer, initGamePlayerModel } from './models/game-player.model';
import { initUserModel, User } from './models/user.model';

export const SEQUELIZE_TOKEN = 'SEQUELIZE';

@Global()
@Module({
  providers: [
    {
      provide: SEQUELIZE_TOKEN,
      useFactory: async () => {
        const useSsl =
          process.env.DB_SSL === 'true' ||
          (process.env.NODE_ENV === 'production' && process.env.DB_SSL !== 'false');

        const sequelize = new Sequelize(
          process.env.DB_NAME!,
          process.env.DB_USER!,
          process.env.DB_PASSWORD,
          {
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT),
            dialect: 'postgres',
            logging: false,
            ...(useSsl
              ? { dialectOptions: { ssl: { require: true, rejectUnauthorized: false } } }
              : {}),
          },
        );

        initUserModel(sequelize);
        initGameModel(sequelize);
        initGamePlayerModel(sequelize);

        Game.belongsTo(User, { as: 'winner', foreignKey: 'winner_user_id' });
        Game.hasMany(GamePlayer, { as: 'players', foreignKey: 'game_id' });
        GamePlayer.belongsTo(Game, { as: 'game', foreignKey: 'game_id' });
        GamePlayer.belongsTo(User, { as: 'user', foreignKey: 'user_id' });
        User.hasMany(GamePlayer, { as: 'gamePlayers', foreignKey: 'user_id' });

        await sequelize.authenticate();
        await sequelize.sync();
        return sequelize;
      },
    },
  ],
  exports: [SEQUELIZE_TOKEN],
})
export class DatabaseModule {}
