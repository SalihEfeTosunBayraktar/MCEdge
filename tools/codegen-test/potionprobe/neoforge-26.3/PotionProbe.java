package dev.mcedge.wavethree.custom;

// Q347 runtime probe (copied in by tools/codegen-test/potion-runtime.sh, removed afterwards): /potionprobe asks the
// server's recipe manager which recipe each input makes. A water bottle must match the potion_water_* recipes and an
// awkward potion none; a tipped arrow of ruby_brew must match potion_brew_cutting and one of poison none.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree")
public final class PotionProbe {
    private PotionProbe() {}

    @net.neoforged.bus.api.SubscribeEvent
    public static void commands(net.neoforged.neoforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.commands.Commands.literal("potionprobe").executes(ctx -> {
            run(ctx.getSource().getServer());
            return 1;
        }));
    }

    static String id(java.util.Optional<? extends net.minecraft.world.item.crafting.RecipeHolder<?>> found) {
        return found.map(h -> h.id().identifier().toString()).orElse("none");
    }

    public static void run(net.minecraft.server.MinecraftServer server) {
        net.minecraft.server.level.ServerLevel level = server.overworld();
        net.minecraft.world.item.crafting.RecipeManager recipes = server.getRecipeManager();
        net.minecraft.world.item.Item potion = net.minecraft.world.item.Items.POTION;
        net.minecraft.world.item.ItemStack water = net.minecraft.world.item.alchemy.PotionContents.createItemStack(potion, net.minecraft.world.item.alchemy.Potions.WATER);
        net.minecraft.world.item.ItemStack awkward = net.minecraft.world.item.alchemy.PotionContents.createItemStack(potion, net.minecraft.world.item.alchemy.Potions.AWKWARD);
        net.minecraft.world.item.ItemStack stick = new net.minecraft.world.item.ItemStack(net.minecraft.world.item.Items.STICK);
        var brew = net.minecraft.core.registries.BuiltInRegistries.POTION.get(net.minecraft.resources.Identifier.parse("wavethree:ruby_brew")).orElseThrow();
        net.minecraft.world.item.ItemStack brewArrow = net.minecraft.world.item.alchemy.PotionContents.createItemStack(net.minecraft.world.item.Items.TIPPED_ARROW, brew);
        net.minecraft.world.item.ItemStack poisonArrow = net.minecraft.world.item.alchemy.PotionContents.createItemStack(net.minecraft.world.item.Items.TIPPED_ARROW, net.minecraft.world.item.alchemy.Potions.POISON);
        var crafting = net.minecraft.world.item.crafting.RecipeType.CRAFTING;
        System.out.println("[potion] shapeless water=" + id(recipes.getRecipeFor(crafting, net.minecraft.world.item.crafting.CraftingInput.of(1, 1, java.util.List.of(water)), level))
            + " awkward=" + id(recipes.getRecipeFor(crafting, net.minecraft.world.item.crafting.CraftingInput.of(1, 1, java.util.List.of(awkward)), level)));
        System.out.println("[potion] shaped water=" + id(recipes.getRecipeFor(crafting, net.minecraft.world.item.crafting.CraftingInput.of(1, 2, java.util.List.of(water, stick)), level))
            + " awkward=" + id(recipes.getRecipeFor(crafting, net.minecraft.world.item.crafting.CraftingInput.of(1, 2, java.util.List.of(awkward, stick)), level)));
        System.out.println("[potion] smelting water=" + id(recipes.getRecipeFor(net.minecraft.world.item.crafting.RecipeType.SMELTING, new net.minecraft.world.item.crafting.SingleRecipeInput(water), level))
            + " awkward=" + id(recipes.getRecipeFor(net.minecraft.world.item.crafting.RecipeType.SMELTING, new net.minecraft.world.item.crafting.SingleRecipeInput(awkward), level)));
        System.out.println("[potion] cutting brew=" + id(recipes.getRecipeFor(net.minecraft.world.item.crafting.RecipeType.STONECUTTING, new net.minecraft.world.item.crafting.SingleRecipeInput(brewArrow), level))
            + " poison=" + id(recipes.getRecipeFor(net.minecraft.world.item.crafting.RecipeType.STONECUTTING, new net.minecraft.world.item.crafting.SingleRecipeInput(poisonArrow), level)));
    }
}
