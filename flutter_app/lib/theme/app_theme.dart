import 'package:flutter/material.dart';

class EmbyvTheme {
  static const Color bgCanvas = Color(0xFF0B1118);
  static const Color bgSurface = Color(0xFF141920);
  static const Color bgElevated = Color(0xFF181E26);
  static const Color bgControl = Color(0xFF20262E);
  static const Color bgControlHover = Color(0xFF2A313B);
  static const Color textPrimary = Color(0xFFF5F7FA);
  static const Color textSecondary = Color(0xFFA8B3C2);
  static const Color textMuted = Color(0xFF6B7785);
  static const Color accentEmby = Color(0xFF52B54B);
  static const Color accentStar = Color(0xFFF5B82E);
  static const Color accentDanger = Color(0xFFFF5A5F);
  static const Color borderSubtle = Color(0x14FFFFFF);
  static const Color borderDefault = Color(0x24FFFFFF);

  static ThemeData darkTheme() {
    final base = ThemeData.dark(useMaterial3: true);
    return base.copyWith(
      scaffoldBackgroundColor: bgCanvas,
      colorScheme: const ColorScheme.dark(
        surface: bgSurface,
        primary: textPrimary,
        onPrimary: Color(0xFF0E1318),
        secondary: accentEmby,
        onSecondary: Colors.white,
        error: accentDanger,
      ),
      cardColor: bgSurface,
      dividerColor: borderSubtle,
      appBarTheme: const AppBarTheme(
        backgroundColor: bgCanvas,
        foregroundColor: textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
      ),
      navigationRailTheme: const NavigationRailThemeData(
        backgroundColor: bgSurface,
        indicatorColor: Color(0x22FFFFFF),
        selectedIconTheme: IconThemeData(color: textPrimary),
        unselectedIconTheme: IconThemeData(color: textSecondary),
        selectedLabelTextStyle: TextStyle(
          color: textPrimary,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
        unselectedLabelTextStyle: TextStyle(
          color: textSecondary,
          fontSize: 12,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: bgSurface,
        indicatorColor: const Color(0x22FFFFFF),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            color: selected ? textPrimary : textSecondary,
            fontSize: 11.5,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
          );
        }),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: bgControl,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: borderDefault),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: borderSubtle),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: textPrimary, width: 1.4),
        ),
        hintStyle: const TextStyle(color: textMuted),
        labelStyle: const TextStyle(color: textSecondary),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: bgElevated,
        contentTextStyle: const TextStyle(color: textPrimary),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }
}
