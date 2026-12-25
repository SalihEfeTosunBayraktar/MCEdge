/**
 * Boats on 1.21.1, whose boat item, dispenser behaviour and renderer only know the boat types of the game: the item and
 * the dispenser behaviour place the element's own entity as vanilla's do, and the renderer draws the vanilla model with
 * the element's texture (special_entity.ts).
 */

/** The item class of a boat entity class `cls`; `type` is its entity type. */
export const boatItemForm = (cls: string, type: string): string => `
    /** The boat's item: places the boat on the block or water looked at, as vanilla boat items do. */
    public static class BoatItemForm extends net.minecraft.world.item.Item {
        public BoatItemForm(net.minecraft.world.item.Item.Properties properties) {
            super(properties);
        }

        @Override
        public net.minecraft.world.InteractionResultHolder<net.minecraft.world.item.ItemStack> use(net.minecraft.world.level.Level world, net.minecraft.world.entity.player.Player player, net.minecraft.world.InteractionHand hand) {
            net.minecraft.world.item.ItemStack stack = player.getItemInHand(hand);
            net.minecraft.world.phys.BlockHitResult hit = getPlayerPOVHitResult(world, player, net.minecraft.world.level.ClipContext.Fluid.ANY);
            if (hit.getType() != net.minecraft.world.phys.HitResult.Type.BLOCK) return net.minecraft.world.InteractionResultHolder.pass(stack);
            net.minecraft.world.phys.Vec3 eye = player.getEyePosition();
            for (net.minecraft.world.entity.Entity entity : world.getEntities(player, player.getBoundingBox().expandTowards(player.getViewVector(1.0F).scale(5.0)).inflate(1.0), net.minecraft.world.entity.EntitySelector.NO_SPECTATORS.and(net.minecraft.world.entity.Entity::isPickable))) {
                if (entity.getBoundingBox().inflate(entity.getPickRadius()).contains(eye)) return net.minecraft.world.InteractionResultHolder.pass(stack);
            }
            ${cls} boat = new ${cls}(${type}, world);
            boat.setPos(hit.getLocation());
            boat.setYRot(player.getYRot());
            if (world instanceof net.minecraft.server.level.ServerLevel server) net.minecraft.world.entity.EntityType.<${cls}>createDefaultStackConfig(server, stack, player).accept(boat);
            if (!world.noCollision(boat, boat.getBoundingBox())) return net.minecraft.world.InteractionResultHolder.fail(stack);
            if (!world.isClientSide()) {
                world.addFreshEntity(boat);
                world.gameEvent(player, net.minecraft.world.level.gameevent.GameEvent.ENTITY_PLACE, hit.getLocation());
                stack.consume(1, player);
            }
            player.awardStat(net.minecraft.stats.Stats.ITEM_USED.get(this));
            return net.minecraft.world.InteractionResultHolder.sidedSuccess(stack, world.isClientSide());
        }
    }
`;

/** Statement registering the dispenser behaviour: on water, or in air above water. `cls` is fully qualified. */
export const boatDispense = (cls: string, type: string, item: string): string => `net.minecraft.world.level.block.DispenserBlock.registerBehavior(${item}, new net.minecraft.core.dispenser.DefaultDispenseItemBehavior() {
                @Override
                protected net.minecraft.world.item.ItemStack execute(net.minecraft.core.dispenser.BlockSource source, net.minecraft.world.item.ItemStack stack) {
                    net.minecraft.core.Direction facing = source.state().getValue(net.minecraft.world.level.block.DispenserBlock.FACING);
                    net.minecraft.server.level.ServerLevel world = source.level();
                    net.minecraft.core.BlockPos front = source.pos().relative(facing);
                    ${cls} boat = new ${cls}(${type}, world);
                    double lift;
                    if (boat.canBoatInFluid(world.getFluidState(front))) {
                        lift = 1.0;
                    } else if (world.getBlockState(front).isAir() && boat.canBoatInFluid(world.getFluidState(front.below()))) {
                        lift = 0.0;
                    } else {
                        return new net.minecraft.core.dispenser.DefaultDispenseItemBehavior().dispense(source, stack);
                    }
                    double reach = 0.5625 + boat.getBbWidth() / 2.0;
                    net.minecraft.world.phys.Vec3 center = source.center();
                    net.minecraft.world.entity.EntityType.<${cls}>createDefaultStackConfig(world, stack, null).accept(boat);
                    boat.setPos(center.x() + facing.getStepX() * reach, center.y() + facing.getStepY() * 1.125 + lift, center.z() + facing.getStepZ() * reach);
                    boat.setYRot(facing.toYRot());
                    world.addFreshEntity(boat);
                    stack.shrink(1);
                    return stack;
                }

                @Override
                protected void playSound(net.minecraft.core.dispenser.BlockSource source) {
                    source.level().levelEvent(1000, source.pos(), 0);
                }
            });`;

/** Source of the renderer class. `model`: "Boat", "ChestBoat", "Raft" or "ChestRaft". */
export function boatRenderer(pkg: string, cls: string, model: string, texture: string): string {
  const chest = model.startsWith("Chest");
  const variant = `net.minecraft.world.entity.vehicle.Boat.Type.${model.endsWith("Raft") ? "BAMBOO" : "OAK"}`;
  const M = "net.minecraft.client.model";
  return `package ${pkg}.client;

/** Generated by MCEdge. */
public class ${cls} extends net.minecraft.client.renderer.entity.BoatRenderer {
    private final com.mojang.datafixers.util.Pair<net.minecraft.resources.ResourceLocation, ${M}.ListModel<net.minecraft.world.entity.vehicle.Boat>> look;

    public ${cls}(net.minecraft.client.renderer.entity.EntityRendererProvider.Context context) {
        super(context, ${chest});
        this.look = com.mojang.datafixers.util.Pair.of(${texture}, new ${M}.${model}Model(context.bakeLayer(${M}.geom.ModelLayers.${chest ? "createChestBoatModelName" : "createBoatModelName"}(${variant}))));
    }

    @Override
    public com.mojang.datafixers.util.Pair<net.minecraft.resources.ResourceLocation, ${M}.ListModel<net.minecraft.world.entity.vehicle.Boat>> getModelWithLocation(net.minecraft.world.entity.vehicle.Boat boat) {
        return this.look;
    }
}
`;
}
