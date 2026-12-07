import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface GameAttributes {
  id: string;
  room_code: string;
  winner_user_id: string | null;
  status: 'completed' | 'forfeit' | 'cancelled';
  started_at: Date;
  finished_at: Date;
  duration_seconds: number;
}

export type GameCreationAttributes = Optional<GameAttributes, 'id'>;

export class Game extends Model<GameAttributes, GameCreationAttributes> implements GameAttributes {
  declare id: string;
  declare room_code: string;
  declare winner_user_id: string | null;
  declare status: 'completed' | 'forfeit' | 'cancelled';
  declare started_at: Date;
  declare finished_at: Date;
  declare duration_seconds: number;
}

export function initGameModel(sequelize: Sequelize): typeof Game {
  Game.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      room_code: {
        type: DataTypes.STRING(6),
        allowNull: false,
      },
      winner_user_id: {
        type: DataTypes.UUID,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM('completed', 'forfeit', 'cancelled'),
        allowNull: false,
      },
      started_at: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      finished_at: {
        type: DataTypes.DATE,
        allowNull: false,
      },
      duration_seconds: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
    },
    {
      sequelize,
      tableName: 'games',
      underscored: true,
      timestamps: false,
    },
  );
  return Game;
}
