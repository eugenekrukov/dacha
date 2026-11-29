package ru.dachakalend.app.ui.garden

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Spa
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import ru.dachakalend.app.ui.crops.CROP_CATEGORIES
import ru.dachakalend.app.ui.theme.NunitoFamily

@Composable
fun OnboardingCropsScreen(
    onDone: () -> Unit,
    onOpenPaywall: () -> Unit = {},
    viewModel: OnboardingCropsViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsState()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()

    // Если часть выбранных культур не создалась из-за free-лимита (сервер вернул 402) — не молчим:
    // показываем, сколько добавилось, и предлагаем перейти на Про. Уходим на done в любом случае
    // (после закрытия снекбара) — экран онбординга не блокирует продолжение.
    LaunchedEffect(state.done) {
        if (!state.done) return@LaunchedEffect
        if (state.skippedForPaywall > 0) {
            val added = state.selected.size - state.skippedForPaywall
            val result = snackbarHostState.showSnackbar(
                message = "Добавлено $added из ${state.selected.size} — бесплатно доступны 3 посадки одновременно",
                actionLabel = "Перейти на Про",
                duration = SnackbarDuration.Long
            )
            // Сначала «Сегодня», потом Paywall поверх: onDone() очищает стек до онбординга,
            // и в обратном порядке он закрывал только что открытый Paywall.
            onDone()
            if (result == SnackbarResult.ActionPerformed) onOpenPaywall()
            return@LaunchedEffect
        }
        onDone()
    }

    Scaffold(
        // 124dp = кнопка 52 + «Пропустить» 48 + отступ 24: снекбар не должен закрывать «Добавить».
        snackbarHost = { SnackbarHost(snackbarHostState, Modifier.padding(bottom = 124.dp)) }
    ) { innerPadding ->
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(innerPadding)
            .padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Spacer(Modifier.height(32.dp))
        Icon(Icons.Default.Spa, contentDescription = null,
            tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(48.dp))
        Spacer(Modifier.height(8.dp))
        Text(
            "Что вы выращиваете?",
            fontFamily = NunitoFamily,
            fontWeight = FontWeight.Black,
            fontSize = 24.sp,
            color = MaterialTheme.colorScheme.onBackground
        )
        Text(
            "Покажем, что делать с каждой из них уже сегодня — полив, подкормка, сроки",
            fontFamily = NunitoFamily,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
        state.limit?.let { limit ->
            Spacer(Modifier.height(8.dp))
            Text(
                "Бесплатно до $limit посадок: выбрано ${state.selected.size} из $limit",
                fontFamily = NunitoFamily,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }

        Spacer(Modifier.height(16.dp))

        if (state.isLoading) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
            }
        } else {
            var search by rememberSaveable { mutableStateOf("") }
            var category by rememberSaveable { mutableStateOf<String?>(null) }

            // Поиск культуры — список большой, ручной перебор утомителен (жалоба тестера).
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                placeholder = { Text("Поиск культуры...", fontFamily = NunitoFamily) },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                trailingIcon = {
                    if (search.isNotEmpty()) {
                        IconButton(onClick = { search = "" }) {
                            Icon(Icons.Default.Clear, contentDescription = "Очистить")
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                textStyle = LocalTextStyle.current.copy(fontFamily = NunitoFamily)
            )

            // Фильтр по категории (только когда не идёт поиск — как на экране «Культуры»).
            if (search.isBlank()) {
                LazyRow(
                    contentPadding = PaddingValues(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(CROP_CATEGORIES) { (key, label) ->
                        FilterChip(
                            selected = category == key,
                            onClick = { category = key },
                            shape = RoundedCornerShape(100.dp),
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = Color.White
                            ),
                            label = { Text(label, fontFamily = NunitoFamily, fontWeight = FontWeight.Bold, softWrap = false) }
                        )
                    }
                }
            }

            val q = search.trim()
            val visible = state.crops.filter { crop ->
                (q.isBlank() || crop.name.contains(q, ignoreCase = true)) &&
                (search.isNotBlank() || category == null || crop.category == category)
            }

            if (visible.isEmpty()) {
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text(
                        if (q.isNotBlank()) "Ничего не найдено по «$q»" else "Культуры не найдены",
                        fontFamily = NunitoFamily,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(3),
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(vertical = 8.dp)
                ) {
                    items(visible) { crop ->
                        val selected = crop.id in state.selected
                        // Свой чип вместо FilterChip: у Material3-FilterChip фиксированная высота в
                        // одну строку — длинные названия («Капуста белокочанная») обрезались до «Капуста…».
                        // Здесь текст переносится на 2 строки, а чип растёт по высоте.
                        Surface(
                            onClick = {
                                if (!viewModel.toggleCrop(crop.id)) scope.launch {
                                    snackbarHostState.currentSnackbarData?.dismiss()
                                    val result = snackbarHostState.showSnackbar(
                                        message = "Бесплатно — до ${state.limit} посадок одновременно. Снимите одну или перейдите на Про",
                                        actionLabel = "Перейти на Про",
                                        duration = SnackbarDuration.Long
                                    )
                                    if (result == SnackbarResult.ActionPerformed) onOpenPaywall()
                                }
                            },
                            shape = RoundedCornerShape(16.dp),
                            color = if (selected) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.surface,
                            contentColor = if (selected) Color.White
                                           else MaterialTheme.colorScheme.onSurface,
                            border = BorderStroke(
                                1.dp,
                                if (selected) MaterialTheme.colorScheme.primary
                                else MaterialTheme.colorScheme.outlineVariant
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    text = crop.name,
                                    fontFamily = NunitoFamily,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 12.sp,
                                    lineHeight = 14.sp,
                                    textAlign = TextAlign.Center,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        // Button (filled) — главное CTA; TextButton — второстепенное действие («Пропустить»),
        // UI_MANIFEST.md §3.4. Раньше это была одна кнопка, менявшая роль при 0 выбранных —
        // «Пропустить» выглядел равноценной опцией, а не запасным путём.
        Button(
            onClick = { viewModel.addSelected() },
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(16.dp),
            enabled = !state.isSaving && state.selected.isNotEmpty()
        ) {
            if (state.isSaving) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    color = MaterialTheme.colorScheme.onPrimary,
                    strokeWidth = 2.dp
                )
            } else {
                Text(
                    text = "Добавить (${state.selected.size})",
                    fontFamily = NunitoFamily,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    softWrap = false,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }

        TextButton(
            onClick = { viewModel.skip() },
            enabled = !state.isSaving
        ) {
            Text("Пропустить", fontFamily = NunitoFamily, fontWeight = FontWeight.SemiBold)
        }

        Spacer(Modifier.height(24.dp))
    }
    }
}


