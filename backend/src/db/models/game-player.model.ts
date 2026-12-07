import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface GamePlayerAttributes {
  id: string;
  game_id: string;
  user_id: string;
  result: 'won' | 'lost' | 'cancelled';
  cards_remaining: number;
}

export type GamePlayerCreationAttributes = Optional<GamePlayerAttributes, 'id'>;

export class GamePlayer
  extends Model<GamePlayerAttributes, GamePlayerCreationAttributes>
  implements GamePlayerAttributes
{
  declare id: string;
  declare game_id: string;
  declare user_id: string;
  declare result: 'won' | 'lost' | 'cancelled';
  declare cards_remaining: number;
}

export function initGamePlayerModel(sequelize: Sequelize): typeof GamePlayer {
  GamePlayer.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      game_id: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      user_id: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      result: {
        type: DataTypes.ENUM('won', 'lost', 'cancelled'),
        allowNull: false,
      },
      cards_remaining: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
    },
    {
      sequelize,
      tableName: 'game_players',
      underscored: true,
      timestamps: false,
    },
  );
  return GamePlayer;
}
