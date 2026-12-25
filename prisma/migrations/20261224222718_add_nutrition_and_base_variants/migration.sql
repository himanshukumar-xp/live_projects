-- CreateEnum
CREATE TYPE "BaseVariant" AS ENUM ('REGULAR', 'LESS_OIL');

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "calories" INTEGER,
ADD COLUMN     "proteinGrams" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "DishBasePrep" DROP CONSTRAINT "DishBasePrep_pkey",
ADD COLUMN     "variant" "BaseVariant" NOT NULL DEFAULT 'REGULAR',
ADD CONSTRAINT "DishBasePrep_pkey" PRIMARY KEY ("dishId", "basePrepId", "variant");
